import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import {
  Address,
  encodeFunctionData,
  formatEther,
  getAddress,
  Hex,
  keccak256,
  parseEther,
  toHex,
  zeroAddress,
  zeroHash,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { BASE_AGENT_LABELS, getAgentProfile } from '../../src/lib/config/agents';
import {
  getAgentPrivateKey,
  getConfiguredErc8004AgentId,
  getDeskOwnerPrivateKey,
  getPublicEnsConfig,
} from '../../src/lib/config/env';
import {
  ETH_REGISTRAR_ABI,
  MOCK_ERC20_ABI,
  PERMISSIONED_REGISTRY_ABI,
  PERMISSIONED_RESOLVER_ABI,
} from '../../src/lib/ens/abis';
import {
  SEPOLIA_CHAIN_ID,
  SEPOLIA_ENSV2_ADDRESSES,
  sepoliaAddressUrl,
  sepoliaTxUrl,
} from '../../src/lib/ens/addresses';
import { createSepoliaPublicClient, createSepoliaWalletClient } from '../../src/lib/ens/clients';
import { AGENT_MUTABLE_TEXT_KEYS, RESOLVER_ROLES, textKeyResource } from '../../src/lib/ens/eac';
import { buildAgentContext, buildAgentEndpoints } from '../../src/lib/ens/ensip26';
import {
  deployUserRegistryProxyForParent,
  ensureErc8004AgentId,
  spawnAgentSubname,
} from '../../src/lib/ens/fleet';
import {
  buildGrantScopedTextCalls,
  deployPermissionedResolverProxy,
  dnsEncodeName,
  safeGetEnsText,
} from '../../src/lib/ens/resolver';

const MIN_AGENT_GAS = parseEther('0.005');
const DRIP_AGENT_AMOUNT = parseEther('0.01');
const ONE_YEAR_SECONDS = 365n * 24n * 60n * 60n;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findContractDeploymentBlock(
  client: ReturnType<typeof createSepoliaPublicClient>,
  address: Address,
): Promise<bigint> {
  const latest = await client.getBlockNumber();
  const codeNow = await client.getCode({ address, blockNumber: latest });
  if (!codeNow || codeNow === '0x') {
    return latest;
  }

  // Binary search across recent 200k blocks first, or from 0 if needed
  let low = latest > 500_000n ? latest - 500_000n : 0n;
  const codeAtLow = await client.getCode({ address, blockNumber: low }).catch(() => '0x');
  if (codeAtLow && codeAtLow !== '0x') {
    low = 0n;
  }
  let high = latest;
  while (low < high) {
    const mid = (low + high) / 2n;
    const code = await client.getCode({ address, blockNumber: mid }).catch(() => '0x');
    if (code && code !== '0x') {
      high = mid;
    } else {
      low = mid + 1n;
    }
  }
  return low;
}

async function main() {
  const cfg = getPublicEnsConfig();
  const publicClient = createSepoliaPublicClient(cfg.sepoliaRpcUrl);
  const ownerKey = getDeskOwnerPrivateKey();
  const ownerWallet = createSepoliaWalletClient(ownerKey, cfg.sepoliaRpcUrl);
  const ownerAddr = ownerWallet.account.address;

  console.log('\n============================================================');
  console.log(' DarwinDesk — Phase 1 ENSv2 Bootstrap (Ethereum Sepolia)');
  console.log('============================================================');
  console.log(`Parent Domain  : ${cfg.parentDomain}`);
  console.log(`App Base URL   : ${cfg.appBaseUrl}`);
  console.log(`Desk Owner     : ${ownerAddr}`);
  console.log(`ERC-8004 Reg.  : ${cfg.erc8004RegistryAddress}`);

  const ownerBalance = await publicClient.getBalance({ address: ownerAddr });
  console.log(`Owner Balance  : ${formatEther(ownerBalance)} Sepolia ETH`);
  if (ownerBalance < parseEther('0.02')) {
    throw new Error(
      `DESK_OWNER (${ownerAddr}) needs Sepolia ETH (>= 0.10 ETH recommended). Current: ${formatEther(ownerBalance)} ETH`,
    );
  }

  // ---------------------------------------------------------------------------
  // 1. Auto-drip 0.01 Sepolia ETH to each agent wallet if balance < 0.005 ETH
  // ---------------------------------------------------------------------------
  console.log('\n[1/5] Checking agent gas balances (auto-drip 0.01 ETH if < 0.005 ETH)...');
  for (const label of BASE_AGENT_LABELS) {
    const agentAccount = privateKeyToAccount(getAgentPrivateKey(label));
    const bal = await publicClient.getBalance({ address: agentAccount.address });
    if (bal < MIN_AGENT_GAS) {
      console.log(
        `  -> Topping up ${label} (${agentAccount.address}): current=${formatEther(bal)} ETH, sending 0.01 ETH...`,
      );
      const txHash = await ownerWallet.sendTransaction({
        to: agentAccount.address,
        value: DRIP_AGENT_AMOUNT,
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      console.log(`     Funded: ${sepoliaTxUrl(txHash)}`);
    } else {
      console.log(`  -> ${label} (${agentAccount.address}): ${formatEther(bal)} ETH (OK)`);
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Register or verify parent .eth domain on ENSv2 ETHRegistrar / ETHRegistry
  // ---------------------------------------------------------------------------
  console.log(`\n[2/5] Checking parent domain "${cfg.parentDomain}" on Sepolia ENSv2...`);
  const parentLabelHash = BigInt(keccak256(toHex(cfg.parentLabel)));
  let parentState = await publicClient.readContract({
    address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getState',
    args: [parentLabelHash],
  });

  if (parentState.status === 2) {
    if (parentState.latestOwner.toLowerCase() !== ownerAddr.toLowerCase()) {
      throw new Error(
        `"${cfg.parentDomain}" is already registered to ${parentState.latestOwner} (not DESK_OWNER ${ownerAddr}). Set a different available PARENT_DOMAIN in .env and re-run.`,
      );
    }
    console.log(
      `  -> "${cfg.parentDomain}" already owned by DESK_OWNER (tokenId=${parentState.tokenId.toString()})`,
    );
  } else {
    const available = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar,
      abi: ETH_REGISTRAR_ABI,
      functionName: 'isAvailable',
      args: [cfg.parentLabel],
    });
    if (!available) {
      throw new Error(
        `"${cfg.parentDomain}" is not available on ETHRegistrar (may be in grace/reserved). Pick another PARENT_DOMAIN in .env.`,
      );
    }

    const [basePrice, premium] = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar,
      abi: ETH_REGISTRAR_ABI,
      functionName: 'getRegisterPrice',
      args: [cfg.parentLabel, ONE_YEAR_SECONDS, SEPOLIA_ENSV2_ADDRESSES.MockUSDC],
    });
    const totalCost = basePrice + premium;
    console.log(`  -> Registration price: ${totalCost.toString()} MockUSDC base units`);

    const usdcBalance = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
      abi: MOCK_ERC20_ABI,
      functionName: 'balanceOf',
      args: [ownerAddr],
    });
    if (usdcBalance < totalCost) {
      const mintAmount = totalCost + 10_000_000n;
      console.log(`  -> Minting ${mintAmount.toString()} MockUSDC from open Sepolia faucet...`);
      const mintTx = await ownerWallet.writeContract({
        address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
        abi: MOCK_ERC20_ABI,
        functionName: 'mint',
        args: [ownerAddr, mintAmount],
      });
      await publicClient.waitForTransactionReceipt({ hash: mintTx });
      console.log(`     Minted MockUSDC: ${sepoliaTxUrl(mintTx)}`);
    }

    const allowance = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
      abi: MOCK_ERC20_ABI,
      functionName: 'allowance',
      args: [ownerAddr, SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar],
    });
    if (allowance < totalCost) {
      console.log('  -> Approving ETHRegistrar to spend MockUSDC...');
      const approveTx = await ownerWallet.writeContract({
        address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
        abi: MOCK_ERC20_ABI,
        functionName: 'approve',
        args: [SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar, totalCost],
      });
      await publicClient.waitForTransactionReceipt({ hash: approveTx });
      console.log(`     Approved: ${sepoliaTxUrl(approveTx)}`);
    }

    // Deploy parent PermissionedResolver proxy with ETH address + description
    const parentDns = dnsEncodeName(cfg.parentDomain);
    const parentCalls: Hex[] = [
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: 'setAddress',
        args: [parentDns, 60n, ownerAddr],
      }),
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: 'setText',
        args: [
          parentDns,
          'description',
          'DarwinDesk — Evolutionary Governed Multi-Agent DeFi Trading Desk (ENSv2)',
        ],
      }),
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: 'setText',
        args: [parentDns, 'url', cfg.appBaseUrl],
      }),
    ];

    console.log('  -> Deploying PermissionedResolver proxy for parent domain...');
    const { resolverAddress: parentResolver, txHash: resolverTx } =
      await deployPermissionedResolverProxy({
        publicClient,
        walletClient: ownerWallet,
        saltSeed: `parent:${cfg.parentDomain}`,
        initialCalls: parentCalls,
      });
    console.log(`     Parent Resolver: ${parentResolver} (${sepoliaTxUrl(resolverTx)})`);

    const secret = keccak256(toHex(`${cfg.parentDomain}:${Date.now()}:${Math.random()}`));
    const commitment = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar,
      abi: ETH_REGISTRAR_ABI,
      functionName: 'makeCommitment',
      args: [
        cfg.parentLabel,
        ownerAddr,
        secret,
        zeroAddress,
        parentResolver,
        ONE_YEAR_SECONDS,
        zeroHash,
      ],
    });

    const minAge = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar,
      abi: ETH_REGISTRAR_ABI,
      functionName: 'MIN_COMMITMENT_AGE',
    });

    console.log('  -> Submitting ETHRegistrar.commit()...');
    const commitTx = await ownerWallet.writeContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar,
      abi: ETH_REGISTRAR_ABI,
      functionName: 'commit',
      args: [commitment],
    });
    await publicClient.waitForTransactionReceipt({ hash: commitTx });
    console.log(`     Committed: ${sepoliaTxUrl(commitTx)}`);

    const waitSeconds = Number(minAge) + 5;
    console.log(`  -> Waiting ${waitSeconds}s for MIN_COMMITMENT_AGE (${minAge}s + 5s buffer)...`);
    await sleep(waitSeconds * 1000);

    console.log(`  -> Calling ETHRegistrar.register("${cfg.parentLabel}")...`);
    const regTx = await ownerWallet.writeContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistrar,
      abi: ETH_REGISTRAR_ABI,
      functionName: 'register',
      args: [
        cfg.parentLabel,
        ownerAddr,
        secret,
        zeroAddress,
        parentResolver,
        ONE_YEAR_SECONDS,
        SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
        zeroHash,
      ],
    });
    await publicClient.waitForTransactionReceipt({ hash: regTx });
    console.log(`     Registered ${cfg.parentDomain}: ${sepoliaTxUrl(regTx)}`);

    parentState = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'getState',
      args: [parentLabelHash],
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Deploy and attach dedicated UserRegistry subregistry (if not attached)
  // ---------------------------------------------------------------------------
  console.log(`\n[3/5] Checking UserRegistry subregistry for ${cfg.parentDomain}...`);
  let userRegistryAddr = await publicClient.readContract({
    address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getSubregistry',
    args: [cfg.parentLabel],
  });
  let deployBlock: bigint;

  if (userRegistryAddr.toLowerCase() === zeroAddress) {
    console.log('  -> Deploying UserRegistry proxy via VerifiableFactory...');
    const deployed = await deployUserRegistryProxyForParent({
      publicClient,
      ownerWallet,
      parentDomain: cfg.parentDomain,
    });
    userRegistryAddr = deployed.userRegistryAddress;
    deployBlock = deployed.deployBlock;
    console.log(
      `     UserRegistry deployed at ${userRegistryAddr} (block ${deployBlock}): ${sepoliaTxUrl(deployed.txHash)}`,
    );

    console.log('  -> Attaching UserRegistry via ETHRegistry.setSubregistry()...');
    const setSubTx = await ownerWallet.writeContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'setSubregistry',
      args: [parentState.tokenId, userRegistryAddr],
    });
    await publicClient.waitForTransactionReceipt({ hash: setSubTx });
    console.log(`     Attached: ${sepoliaTxUrl(setSubTx)}`);

    console.log('  -> Setting canonical parent pointer via UserRegistry.setParent()...');
    const setParentTx = await ownerWallet.writeContract({
      address: userRegistryAddr,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'setParent',
      args: [SEPOLIA_ENSV2_ADDRESSES.ETHRegistry, cfg.parentLabel],
    });
    await publicClient.waitForTransactionReceipt({ hash: setParentTx });
    console.log(`     Parent pointer set: ${sepoliaTxUrl(setParentTx)}`);
  } else {
    userRegistryAddr = getAddress(userRegistryAddr);
    deployBlock =
      cfg.userRegistryDeployBlock ??
      (await findContractDeploymentBlock(publicClient, userRegistryAddr));
    console.log(`  -> Existing UserRegistry: ${userRegistryAddr} (deploy block ${deployBlock})`);
  }

  // ---------------------------------------------------------------------------
  // 4. Provision 4 agent subnames or sync ENSIP-26 endpoint URLs on re-run
  // ---------------------------------------------------------------------------
  console.log('\n[4/5] Provisioning / syncing 4 specialist agent subnames...');
  const mintedAgentIds: Record<string, string> = {};

  for (const label of BASE_AGENT_LABELS) {
    const fullName = `${label}.${cfg.parentDomain}`;
    const labelhash = BigInt(keccak256(toHex(label)));
    const state = await publicClient.readContract({
      address: userRegistryAddr,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'getState',
      args: [labelhash],
    });

    if (state.status !== 2) {
      console.log(`  -> Spawning new agent subname: ${fullName}...`);
      const spawned = await spawnAgentSubname({ label });
      mintedAgentIds[label] = spawned.erc8004AgentId.toString();
      console.log(
        `     Resolver   : ${spawned.resolverAddress}${spawned.deployResolverTxHash ? ` (${sepoliaTxUrl(spawned.deployResolverTxHash)})` : ''}`,
      );
      if (spawned.grantRolesTxHash) {
        console.log(`     EAC Grants : ${sepoliaTxUrl(spawned.grantRolesTxHash)}`);
      }
      if (spawned.registerSubnameTxHash) {
        console.log(`     Registered : ${sepoliaTxUrl(spawned.registerSubnameTxHash)}`);
      }
      console.log(`     ERC-8004 ID: #${spawned.erc8004AgentId.toString()}`);
    } else {
      console.log(`  -> ${fullName} already registered (owner=${state.latestOwner}). Checking endpoint URLs & EAC...`);
      const resolverAddr = await publicClient.readContract({
        address: userRegistryAddr,
        abi: PERMISSIONED_REGISTRY_ABI,
        functionName: 'getResolver',
        args: [label],
      });

      const agentWallet = createSepoliaWalletClient(getAgentPrivateKey(label), cfg.sepoliaRpcUrl);
      const endpoints = buildAgentEndpoints(label, cfg.appBaseUrl);

      // Resolve current agentId or mint if missing
      const existingIdText = await safeGetEnsText(publicClient, fullName, 'erc8004.agentId');
      let agentId =
        existingIdText && /^\d+$/.test(existingIdText.trim())
          ? BigInt(existingIdText.trim())
          : getConfiguredErc8004AgentId(label);

      if (agentId === undefined) {
        const minted = await ensureErc8004AgentId({
          publicClient,
          walletClient: agentWallet,
          erc8004Registry: cfg.erc8004RegistryAddress,
          label,
          agentUri: endpoints.a2a,
        });
        agentId = minted.agentId;
      }
      mintedAgentIds[label] = agentId.toString();

      // Compare ENSIP-26 endpoints & agent-context against APP_BASE_URL
      const [curMcp, curA2a, curWeb, curContext] = await Promise.all([
        safeGetEnsText(publicClient, fullName, 'agent-endpoint[mcp]'),
        safeGetEnsText(publicClient, fullName, 'agent-endpoint[a2a]'),
        safeGetEnsText(publicClient, fullName, 'agent-endpoint[web]'),
        safeGetEnsText(publicClient, fullName, 'agent-context'),
      ]);

      const expectedContext = buildAgentContext({
        profile: getAgentProfile(label),
        ensName: fullName,
        appBaseUrl: cfg.appBaseUrl,
        erc8004Registry: cfg.erc8004RegistryAddress,
        erc8004ChainId: SEPOLIA_CHAIN_ID,
        erc8004AgentId: agentId,
      });

      const dnsName = dnsEncodeName(fullName);
      const updateCalls: Hex[] = [];
      if (curMcp !== endpoints.mcp) {
        updateCalls.push(
          encodeFunctionData({
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: 'setText',
            args: [dnsName, 'agent-endpoint[mcp]', endpoints.mcp],
          }),
        );
      }
      if (curA2a !== endpoints.a2a) {
        updateCalls.push(
          encodeFunctionData({
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: 'setText',
            args: [dnsName, 'agent-endpoint[a2a]', endpoints.a2a],
          }),
        );
      }
      if (curWeb !== endpoints.web) {
        updateCalls.push(
          encodeFunctionData({
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: 'setText',
            args: [dnsName, 'agent-endpoint[web]', endpoints.web],
          }),
        );
      }
      if (curContext !== expectedContext) {
        updateCalls.push(
          encodeFunctionData({
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: 'setText',
            args: [dnsName, 'agent-context', expectedContext],
          }),
        );
      }

      if (updateCalls.length > 0) {
        console.log(`     Syncing ${updateCalls.length} ENSIP-26 record(s) to ${cfg.appBaseUrl}...`);
        const syncTx = await ownerWallet.writeContract({
          address: getAddress(resolverAddr),
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'multicall',
          args: [updateCalls],
        });
        await publicClient.waitForTransactionReceipt({ hash: syncTx });
        console.log(`     Synced: ${sepoliaTxUrl(syncTx)}`);
      } else {
        console.log(`     Endpoints already synced to ${cfg.appBaseUrl}`);
      }

      // Ensure scoped EAC roles exist for darwindesk.signal & darwindesk.pnl
      const missingKeys: string[] = [];
      for (const key of AGENT_MUTABLE_TEXT_KEYS) {
        const has = await publicClient.readContract({
          address: getAddress(resolverAddr),
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'hasRoles',
          args: [textKeyResource(key), RESOLVER_ROLES.ROLE_SET_TEXT, agentWallet.account.address],
        });
        if (!has) missingKeys.push(key);
      }
      if (missingKeys.length > 0) {
        console.log(`     Granting missing EAC text roles (${missingKeys.join(', ')})...`);
        const grantTx = await ownerWallet.writeContract({
          address: getAddress(resolverAddr),
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'multicall',
          args: [buildGrantScopedTextCalls(missingKeys, agentWallet.account.address)],
        });
        await publicClient.waitForTransactionReceipt({ hash: grantTx });
        console.log(`     Granted: ${sepoliaTxUrl(grantTx)}`);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Print summary & .env additions
  // ---------------------------------------------------------------------------
  console.log('\n[5/5] Bootstrap Complete!');
  console.log('------------------------------------------------------------');
  console.log(`Parent Domain : ${cfg.parentDomain}`);
  console.log(`UserRegistry  : ${userRegistryAddr} (${sepoliaAddressUrl(userRegistryAddr)})`);
  console.log('\nAdd these to your .env / .env.local (and Vercel env vars):');
  console.log(`USER_REGISTRY_DEPLOY_BLOCK=${deployBlock.toString()}`);
  for (const label of BASE_AGENT_LABELS) {
    if (mintedAgentIds[label]) {
      console.log(`ERC8004_AGENT_ID_${label.toUpperCase()}=${mintedAgentIds[label]}`);
    }
  }
  console.log('\nNext step: verify EAC enforcement live on Sepolia:');
  console.log('  pnpm ens:verify-eac\n');
}

main().catch((err) => {
  console.error('\nBootstrap failed:', err);
  process.exit(1);
});
