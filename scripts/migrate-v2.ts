import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { appendFileSync, readFileSync } from 'node:fs';
import { formatFlowReadiness } from '@bloxchain/sdk';
import { Hbar, TokenId, TransferTransaction, AccountId, type Client } from '@hiero-ledger/sdk';
import solc from 'solc';
import {
  type Address,
  formatEther,
  formatUnits,
  type Hex,
  keccak256,
  parseAbi,
  parseEther,
  parseUnits,
  toHex,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createBloxchainWrappers, resolveBasicAccountAddress } from '../src/lib/bloxchain/clients';
import { resolveDeskBloxchainActors } from '../src/lib/bloxchain/config';
import {
  checkDeskExecutionReadiness,
  ensureAgentRolesConfigured,
  ensureMockUsdcWhitelisted,
} from '../src/lib/bloxchain/policy';
import {
  getAgentPrivateKey,
  getDeskOwnerPrivateKey,
  getPublicEnsConfig,
  getUserWalletPrivateKey,
} from '../src/lib/config/env';
import { FLEET_AGENTS } from '../src/lib/config/fleet';
import {
  getWhitelistedVaultTokens,
  HEDERA_ASSETS,
  XSAUCE_TOKEN,
} from '../src/lib/config/tokens';
import { PERMISSIONED_REGISTRY_ABI } from '../src/lib/ens/abis';
import { SEPOLIA_ENSV2_ADDRESSES, sepoliaTxUrl } from '../src/lib/ens/addresses';
import { createSepoliaPublicClient, createSepoliaWalletClient } from '../src/lib/ens/clients';
import { pruneAgentSubname, requireUserRegistryAddress, spawnAgentSubname } from '../src/lib/ens/fleet';
import {
  createHederaSdkClient,
  ensureHederaAccountKeyPopulated,
  ensureSauceTokenAssociated,
  fetchAccountTokenBalance,
  fetchMirrorAccount,
  parseHederaPrivateKey,
  transferHbarToAccountOrAlias,
} from '../src/lib/hedera/accounts';
import { hashscanAccountUrl, hashscanTxUrl, SAUCERSWAP_TESTNET } from '../src/lib/hedera/config';
import { discoverBestSaucerSwapPath, executeSaucerSwap } from '../src/lib/hedera/defi';

const ENV_FILE = '.env.local';
const ERC20_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
]);
const SEPOLIA_AGENT_MIN_ETH = parseEther('0.025');
const SEPOLIA_USER_MIN_ETH = parseEther('0.035');
const HEDERA_MACRO_CUSHION_HBAR = 0.05;
/** HBAR kept in macro until its SAUCE transfer is done (covers the token-transfer fee). */
const HEDERA_MACRO_SAUCE_FEE_HBAR = 0.2;
const HEDERA_OWNER_FLOOR_HBAR = 2.5;
const USDC = HEDERA_ASSETS.USDC;

const links: string[] = [];
const envLinesAdded: string[] = [];

function log(msg: string) {
  console.log(msg);
}

function appendEnv(name: string, value: string) {
  appendFileSync(ENV_FILE, `\n${name}=${value}\n`);
  process.env[name] = value;
  // Never echo secrets: only record the variable name for private keys.
  envLinesAdded.push(name.endsWith('PRIVATE_KEY') ? `${name}=<generated, hidden>` : `${name}=${value}`);
}

function minBig(values: bigint[]): bigint {
  return values.reduce((a, b) => (b < a ? b : a));
}

function roundDownHbar(value: number): number {
  return Math.floor(value * 1e6) / 1e6;
}

async function waitForMirrorAccount(evm: string, timeoutMs = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const info = await fetchMirrorAccount(evm);
    if (info.exists && info.accountId) return info;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return fetchMirrorAccount(evm);
}

// ── Step 1: keys ───────────────────────────────────────────────────────────────
function ensureKeys(): void {
  log('\n[1/6] Checking USER_WALLET and regime keys in .env.local...');
  for (const name of ['USER_WALLET_PRIVATE_KEY', 'AGENT_REGIME_PRIVATE_KEY']) {
    if (process.env[name]?.trim()) {
      log(`  - ${name}: present (${privateKeyToAccount(normalizeKey(process.env[name]!)).address})`);
      continue;
    }
    const key = generatePrivateKey();
    appendEnv(name, key);
    log(`  -> Generated ${name} for ${privateKeyToAccount(key).address} (saved to ${ENV_FILE})`);
  }
}

function normalizeKey(raw: string): Hex {
  const v = raw.trim();
  return (v.startsWith('0x') ? v : `0x${v}`) as Hex;
}

function macroKeyOrNull(): Hex | null {
  return process.env.AGENT_MACRO_PRIVATE_KEY?.trim() ? getAgentPrivateKey('macro') : null;
}

// ── Step 2: Sepolia sweep ──────────────────────────────────────────────────────
async function sendEth(fromKey: Hex, to: Address, value: bigint, label: string) {
  if (value <= 0n) return;
  const pub = createSepoliaPublicClient();
  const wallet = createSepoliaWalletClient(fromKey);
  const hash = await wallet.sendTransaction({ to, value });
  await pub.waitForTransactionReceipt({ hash });
  links.push(`${label}: ${sepoliaTxUrl(hash)}`);
  log(`  -> ${label}: ${formatEther(value)} ETH (${sepoliaTxUrl(hash)})`);
}

const SEPOLIA_DUST_ETH = parseEther('0.0002');

/** ETH a wallet can send after a 2x gas reserve; 0 for dust balances below 0.0002 ETH. */
async function spendableEth(address: Address): Promise<bigint> {
  const pub = createSepoliaPublicClient();
  const [balance, fees] = await Promise.all([pub.getBalance({ address }), pub.estimateFeesPerGas()]);
  if (balance < SEPOLIA_DUST_ETH) return 0n;
  const gasCost = 2n * 21_000n * (fees.maxFeePerGas ?? 0n);
  return balance > gasCost ? balance - gasCost : 0n;
}

async function sweepSepolia(accountAddress: Address) {
  log('\n[2/6] Sepolia: sweeping macro and matching regime / USER_WALLET balances...');
  const pub = createSepoliaPublicClient();
  const ownerKey = getDeskOwnerPrivateKey();
  const macroKey = macroKeyOrNull();
  const userAddr = privateKeyToAccount(getUserWalletPrivateKey()).address;
  const regimeAddr = privateKeyToAccount(getAgentPrivateKey('regime')).address;

  // MockUSDC first: it needs macro's ETH for gas.
  if (macroKey) {
    const macroAddr = privateKeyToAccount(macroKey).address;
    const usdc = await pub.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [macroAddr],
    });
    if (usdc > 0n && (await pub.getBalance({ address: macroAddr })) > 0n) {
      const hash = await createSepoliaWalletClient(macroKey).writeContract({
        address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
        abi: ERC20_ABI,
        functionName: 'transfer',
        args: [accountAddress, usdc],
      });
      await pub.waitForTransactionReceipt({ hash });
      links.push(`macro MockUSDC -> BasicAccount: ${sepoliaTxUrl(hash)}`);
      log(`  -> Returned ${formatUnits(usdc, 6)} MockUSDC from macro to BasicAccount (${sepoliaTxUrl(hash)})`);
    } else {
      log(`  - macro MockUSDC: ${formatUnits(usdc, 6)} (nothing to return)`);
    }
  }

  const peers = await Promise.all(
    ['momentum', 'contrarian', 'risk'].map((l) =>
      pub.getBalance({ address: privateKeyToAccount(getAgentPrivateKey(l)).address }),
    ),
  );
  const minPeer = minBig(peers);
  const target = minPeer > SEPOLIA_AGENT_MIN_ETH ? minPeer : SEPOLIA_AGENT_MIN_ETH;
  const regimeBal = await pub.getBalance({ address: regimeAddr });
  log(`  - Target agent ETH: ${formatEther(target)} | regime has ${formatEther(regimeBal)}`);

  let shortfall = target > regimeBal ? target - regimeBal : 0n;
  if (shortfall > 0n && macroKey) {
    const fromMacro = minBig([shortfall, await spendableEth(privateKeyToAccount(macroKey).address)]);
    await sendEth(macroKey, regimeAddr, fromMacro, 'macro -> regime');
    shortfall -= fromMacro;
  }
  if (shortfall > 0n) await sendEth(ownerKey, regimeAddr, shortfall, 'DESK_OWNER -> regime');

  if (macroKey) {
    const rest = await spendableEth(privateKeyToAccount(macroKey).address);
    if (rest > 0n) await sendEth(macroKey, userAddr, rest, 'macro sweep -> USER_WALLET');
    else log('  - macro ETH below 0.0002 dust threshold: skipping sweep');
  }

  const userBal = await pub.getBalance({ address: userAddr });
  if (userBal < SEPOLIA_USER_MIN_ETH) {
    await sendEth(ownerKey, userAddr, SEPOLIA_USER_MIN_ETH - userBal, 'DESK_OWNER top-up -> USER_WALLET');
  }
  log(`  - USER_WALLET Sepolia: ${formatEther(await pub.getBalance({ address: userAddr }))} ETH`);
}

// ── Step 3: Hedera sweep ───────────────────────────────────────────────────────
interface HederaPayer {
  label: string;
  client: Client;
  accountId: string;
  balance: number;
  floor: number;
}

async function hederaPayer(label: string, rawKey: Hex, floor: number): Promise<HederaPayer | null> {
  const info = await fetchMirrorAccount(privateKeyToAccount(rawKey).address);
  if (!info.exists || !info.accountId) return null;
  return {
    label,
    client: createHederaSdkClient(info.accountId, parseHederaPrivateKey(rawKey)),
    accountId: info.accountId,
    balance: Number(info.hbarBalance),
    floor,
  };
}

/** Pays `amount` HBAR from the first payer that can afford it above its floor. */
async function payHbar(payers: Array<HederaPayer | null>, to: string, amount: number, label: string) {
  for (const p of payers) {
    if (!p || p.balance - amount < p.floor) continue;
    const txId = await transferHbarToAccountOrAlias({
      client: p.client,
      fromAccountId: p.accountId,
      toAccountOrEvmAddress: to,
      hbarAmount: roundDownHbar(amount),
    });
    p.balance -= amount;
    links.push(`${label} (${p.label}): ${hashscanTxUrl(txId)}`);
    log(`  -> ${label}: ${roundDownHbar(amount)} HBAR from ${p.label} (${hashscanTxUrl(txId)})`);
    return;
  }
  log(`  !! ${label}: no payer has ${amount} HBAR spare. Claim faucet HBAR and re-run.`);
}

async function sweepHedera(): Promise<{ userAccountId: string }> {
  log('\n[3/6] Hedera: provisioning regime + USER_WALLET and sweeping macro...');
  const userKey = getUserWalletPrivateKey();
  const userEvm = privateKeyToAccount(userKey).address;
  const regimeEvm = privateKeyToAccount(getAgentPrivateKey('regime')).address;
  const macroKey = macroKeyOrNull();

  const macro = macroKey ? await hederaPayer('macro', macroKey, HEDERA_MACRO_CUSHION_HBAR) : null;
  const owner = await hederaPayer('DESK_OWNER', getDeskOwnerPrivateKey(), HEDERA_OWNER_FLOOR_HBAR);
  const payers = [macro, owner];

  try {
    const peers = await Promise.all(
      ['momentum', 'contrarian', 'risk'].map((l) =>
        fetchMirrorAccount(privateKeyToAccount(getAgentPrivateKey(l)).address),
      ),
    );
    const target = Math.min(...peers.map((p) => Number(p.hbarBalance)));
    const regime = await fetchMirrorAccount(regimeEvm);
    const regimeBal = Number(regime.hbarBalance);
    log(`  - Peer agent HBAR target: ${target} | regime has ${regimeBal}`);
    if (target - regimeBal > 0.01) await payHbar(payers, regimeEvm, target - regimeBal, 'fund regime');

    let user = await fetchMirrorAccount(userEvm);
    if (!user.exists) {
      await payHbar(payers, userEvm, 1, 'create USER_WALLET');
      user = await waitForMirrorAccount(userEvm);
    }
    if (!user.accountId) throw new Error(`USER_WALLET ${userEvm} not visible on Mirror Node yet. Re-run in a minute.`);
    const userAccountId = user.accountId;

    const key = await ensureHederaAccountKeyPopulated({ accountId: userAccountId, rawPrivateKey: userKey });
    log(`  - USER_WALLET key: ${key.alreadyPopulated ? 'already populated' : `populated (${key.keyType ?? 'ECDSA'})`}`);

    // Fund USER_WALLET before any association: each one costs HBAR and 1 HBAR is not enough for both.
    const sweepMacroHbar = async (keep: number, label: string) => {
      if (!macro) return;
      const fresh = await fetchMirrorAccount(macro.accountId);
      const spare = Number(fresh.hbarBalance) - keep;
      if (spare > 0.01) {
        const txId = await transferHbarToAccountOrAlias({
          client: macro.client,
          fromAccountId: macro.accountId,
          toAccountOrEvmAddress: userAccountId,
          hbarAmount: roundDownHbar(spare),
        });
        links.push(`${label}: ${hashscanTxUrl(txId)}`);
        log(`  -> ${label}: ${roundDownHbar(spare)} HBAR (${hashscanTxUrl(txId)})`);
      } else {
        log(`  - ${label}: nothing above ${keep} HBAR to sweep`);
      }
    };
    await sweepMacroHbar(HEDERA_MACRO_SAUCE_FEE_HBAR, 'macro HBAR sweep -> USER_WALLET');
    const fundedBal = Number((await fetchMirrorAccount(userAccountId)).hbarBalance);
    if (fundedBal < 5 && owner && owner.balance > 3) {
      const topUp = Math.min(5 - fundedBal, owner.balance - HEDERA_OWNER_FLOOR_HBAR);
      if (topUp > 0.01) await payHbar([owner], userAccountId, topUp, 'DESK_OWNER top-up -> USER_WALLET');
    }

    for (const [sym, tokenId] of [
      ['SAUCE', SAUCERSWAP_TESTNET.sauceTokenId],
      ['USDC', USDC.tokenId!],
    ] as const) {
      const assoc = await ensureSauceTokenAssociated({ accountId: userAccountId, rawPrivateKey: userKey, tokenId });
      log(`  - USER_WALLET ${sym} association: ${assoc.alreadyAssociated ? 'already' : `done (${assoc.txId})`}`);
    }

    if (macro) {
      const sauce = await fetchAccountTokenBalance(macro.accountId);
      if (BigInt(sauce.rawBalance) > 0n) {
        const tx = await new TransferTransaction()
          .addTokenTransfer(TokenId.fromString(SAUCERSWAP_TESTNET.sauceTokenId), AccountId.fromString(macro.accountId), -Number(sauce.rawBalance))
          .addTokenTransfer(TokenId.fromString(SAUCERSWAP_TESTNET.sauceTokenId), AccountId.fromString(userAccountId), Number(sauce.rawBalance))
          .execute(macro.client);
        await tx.getReceipt(macro.client);
        const txId = tx.transactionId.toString();
        links.push(`macro SAUCE -> USER_WALLET: ${hashscanTxUrl(txId)}`);
        log(`  -> Moved ${sauce.balance} SAUCE from macro to USER_WALLET (${hashscanTxUrl(txId)})`);
      } else {
        log('  - macro SAUCE: 0 (nothing to move)');
      }

      await sweepMacroHbar(HEDERA_MACRO_CUSHION_HBAR, 'macro final HBAR sweep -> USER_WALLET');
    }

    const finalUser = await fetchMirrorAccount(userAccountId);
    const finalOwner = owner ? await fetchMirrorAccount(owner.accountId) : null;
    log(`\n  USER_WALLET  EVM: ${userEvm}`);
    log(`  USER_WALLET  Hedera: ${userAccountId} | ${finalUser.hbarBalance} HBAR | ${hashscanAccountUrl(userAccountId)}`);
    const needsFaucet = Number(finalUser.hbarBalance) < 5 || Number(finalOwner?.hbarBalance ?? 0) < 3;
    log(
      needsFaucet
        ? `  Faucet: RECOMMENDED. Claim 10 testnet HBAR at https://portal.hedera.com/faucet for USER_WALLET (${userEvm}).`
        : '  Faucet: not needed right now.',
    );
    return { userAccountId };
  } finally {
    macro?.client.close();
    owner?.client.close();
  }
}

// ── Step 4: pools + seed swaps ─────────────────────────────────────────────────
async function probeAndSeed(userAccountId: string) {
  log('\n[4/6] SaucerSwap V1 (0.0.19264): probing pools and seeding USER_WALLET...');
  const userKey = getUserWalletPrivateKey();
  const whbar = SAUCERSWAP_TESTNET.whbarTokenEvm;
  const sauce = SAUCERSWAP_TESTNET.sauceTokenEvm;
  const tenthHbar = parseUnits('0.1', 8);

  const probes = [
    { name: 'HBAR -> SAUCE', in: whbar, out: sauce, amount: tenthHbar, outDecimals: 6 },
    { name: 'HBAR -> USDC', in: whbar, out: USDC.evm!, amount: tenthHbar, outDecimals: 6 },
    { name: 'SAUCE -> USDC', in: sauce, out: USDC.evm!, amount: parseUnits('1', 6), outDecimals: 6 },
  ];
  const found: Record<string, Awaited<ReturnType<typeof discoverBestSaucerSwapPath>>> = {};
  for (const p of probes) {
    const best = await discoverBestSaucerSwapPath(p.in, p.out, p.amount);
    found[p.name] = best;
    log(
      best
        ? `  - ${p.name}: LIVE | path ${best.path.join(' > ')} | out ${formatUnits(best.amountOutRaw, p.outDecimals)}`
        : `  - ${p.name}: no V1 pool`,
    );
  }
  if (!found['HBAR -> USDC'] && !found['SAUCE -> USDC']) {
    const xs = await discoverBestSaucerSwapPath(whbar, XSAUCE_TOKEN.evm, tenthHbar);
    log(
      xs
        ? `  - HBAR -> xSAUCE (${XSAUCE_TOKEN.tokenId}): LIVE | out ${formatUnits(xs.amountOutRaw, XSAUCE_TOKEN.decimals)}`
        : `  - HBAR -> xSAUCE (${XSAUCE_TOKEN.tokenId}): no V1 pool`,
    );
    log('  Finding: Circle USDC 0.0.429274 has no live V1 pool. Keep USDC tradableOnTestnet=false in tokens.ts.');
  } else {
    log('  Finding: USDC is routable on V1. Set USDC tradableOnTestnet=true in tokens.ts (Prompt 2).');
  }

  const sauceBal = await fetchAccountTokenBalance(userAccountId);
  if (Number(sauceBal.balance) < 2 && found['HBAR -> SAUCE']) {
    const r = await executeSaucerSwap({ privateKey: userKey, tokenIn: 'HBAR', tokenOut: 'SAUCE', amountIn: '0.2' });
    links.push(`seed 0.2 HBAR -> SAUCE: ${r.explorerUrl}`);
    log(`  -> Swapped 0.2 HBAR -> ${r.expectedOut} SAUCE (${r.explorerUrl})`);
  } else {
    log(`  - USER_WALLET SAUCE: ${sauceBal.balance} (no seed swap needed)`);
  }

  const usdcPath = found['HBAR -> USDC'];
  const usdcBal = await fetchAccountTokenBalance(userAccountId, USDC.tokenId!, USDC.decimals);
  if (usdcPath && Number(usdcBal.balance) < 0.5) {
    const r = await executeSaucerSwap({ privateKey: userKey, tokenIn: 'HBAR', tokenOut: 'USDC', amountIn: '0.5' });
    links.push(`seed 0.5 HBAR -> USDC: ${r.explorerUrl}`);
    log(`  -> Swapped 0.5 HBAR -> ${r.expectedOut} USDC (${r.explorerUrl})`);
  } else {
    log(`  - USER_WALLET USDC: ${usdcBal.balance} (${usdcPath ? 'no seed swap needed' : 'no route, skipped'})`);
  }
}

// ── Step 5: ENS ────────────────────────────────────────────────────────────────
async function migrateEns() {
  log('\n[5/6] ENSv2: registering regime.darwindesk.eth and retiring macro...');
  const cfg = getPublicEnsConfig();
  if (cfg.appBaseUrl.includes('localhost')) {
    log(`  !! APP_BASE_URL is ${cfg.appBaseUrl}: regime's ENSIP-26 endpoints will point at localhost.`);
  }
  const pub = createSepoliaPublicClient();
  const userRegistry = await requireUserRegistryAddress(pub, cfg.parentLabel);
  const isRegistered = async (label: string) => {
    const state = await pub.readContract({
      address: userRegistry,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'getState',
      args: [BigInt(keccak256(toHex(label)))],
    });
    return Number(state.status) === 2;
  };

  if (await isRegistered('regime')) {
    log(`  - regime.${cfg.parentDomain}: already registered`);
  } else {
    const s = await spawnAgentSubname({ label: 'regime' });
    for (const [name, hash] of [
      ['deploy resolver', s.deployResolverTxHash],
      ['grant EAC roles', s.grantRolesTxHash],
      ['register subname', s.registerSubnameTxHash],
    ] as const) {
      if (hash) {
        links.push(`regime ${name}: ${sepoliaTxUrl(hash)}`);
      }
    }
    log(`  -> Registered ${s.fullName} (resolver ${s.resolverAddress}, ERC-8004 #${s.erc8004AgentId})`);
  }

  if (await isRegistered('macro')) {
    const p = await pruneAgentSubname('macro');
    if (p.unregisterTxHash) {
      links.push(`macro unregister: ${sepoliaTxUrl(p.unregisterTxHash)}`);
      log(`  -> Pruned ${p.fullName} (${sepoliaTxUrl(p.unregisterTxHash)})`);
    } else {
      log(`  - macro.${cfg.parentDomain}: already retired`);
    }
  } else {
    log(`  - macro.${cfg.parentDomain}: already retired`);
  }
}

// ── Step 6: Bloxchain ──────────────────────────────────────────────────────────
function compileMockVaultToken(): { abi: unknown[]; bytecode: Hex } {
  const input = {
    language: 'Solidity',
    sources: { 'MockVaultToken.sol': { content: readFileSync('contracts/MockVaultToken.sol', 'utf8') } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'cancun',
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input))) as {
    errors?: Array<{ severity: string; formattedMessage: string }>;
    contracts: Record<string, Record<string, { abi: unknown[]; evm: { bytecode: { object: string } } }>>;
  };
  const errors = (out.errors ?? []).filter((e) => e.severity === 'error');
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
  const c = out.contracts['MockVaultToken.sol'].MockVaultToken;
  return { abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` };
}

async function migrateBloxchain(accountAddress: Address) {
  log('\n[6/6] Bloxchain BasicAccount: vault tokens, whitelist and roles...');
  const pub = createSepoliaPublicClient();
  const ownerKey = getDeskOwnerPrivateKey();
  const ownerAddress = privateKeyToAccount(ownerKey).address;

  const toDeploy = [
    { env: 'BLOXCHAIN_MOCK_WETH_ADDRESS', name: 'Mock Wrapped Ether', symbol: 'MockWETH', decimals: 18, supply: '50' },
    { env: 'BLOXCHAIN_MOCK_WBTC_ADDRESS', name: 'Mock Wrapped Bitcoin', symbol: 'MockWBTC', decimals: 8, supply: '5' },
  ].filter((t) => !process.env[t.env]?.trim());

  if (toDeploy.length) {
    const { abi, bytecode } = compileMockVaultToken();
    const wallet = createSepoliaWalletClient(ownerKey);
    for (const t of toDeploy) {
      const hash = await wallet.deployContract({
        abi,
        bytecode,
        args: [t.name, t.symbol, t.decimals, accountAddress, parseUnits(t.supply, t.decimals)],
      });
      const receipt = await pub.waitForTransactionReceipt({ hash });
      if (!receipt.contractAddress) throw new Error(`${t.symbol} deploy had no contract address (${hash})`);
      appendEnv(t.env, receipt.contractAddress);
      links.push(`deploy ${t.symbol}: ${sepoliaTxUrl(hash)}`);
      log(`  -> Deployed ${t.symbol} at ${receipt.contractAddress} with ${t.supply} minted to BasicAccount`);
    }
  } else {
    log('  - MockWETH and MockWBTC already deployed');
  }

  const momentumKey = getAgentPrivateKey('momentum');
  const momentumAddress = privateKeyToAccount(momentumKey).address;
  const targets = getWhitelistedVaultTokens().map((t) => t.address);
  const whitelist = await ensureMockUsdcWhitelisted({
    publicClient: pub,
    accountAddress,
    ownerAddress,
    ownerPrivateKey: ownerKey,
    broadcasterAddress: momentumAddress,
    broadcasterPrivateKey: momentumKey,
    targets,
  });
  if (whitelist.txHash) links.push(`whitelist vault tokens: ${sepoliaTxUrl(whitelist.txHash)}`);
  log(`  - Whitelist: ${whitelist.changed ? 'updated' : 'already up to date'} (${whitelist.whitelistedTargets.length} targets)`);

  const roles = await ensureAgentRolesConfigured({
    publicClient: pub,
    accountAddress,
    ownerAddress,
    ownerPrivateKey: ownerKey,
    broadcasterAddress: momentumAddress,
    broadcasterPrivateKey: momentumKey,
    actors: resolveDeskBloxchainActors(),
  });
  for (const b of roles.batches ?? []) links.push(`RBAC batch ${b.batchIndex}: ${sepoliaTxUrl(b.txHash)}`);
  log(`  - Roles: ${roles.changed ? `${roles.actionsCount} actions applied` : 'already up to date'}`);

  const { runtimeRbac, guardController } = createBloxchainWrappers({
    publicClient: pub,
    accountAddress,
    readAs: ownerAddress,
  });
  let zeroRoleOk = true;
  for (const agent of FLEET_AGENTS.filter((a) => a.bloxchainRole === 'NONE')) {
    const addr = privateKeyToAccount(getAgentPrivateKey(agent.label)).address;
    const held = await runtimeRbac.getWalletRoles(addr, ownerAddress);
    if (held.length) zeroRoleOk = false;
    log(`  - ${agent.label}: ${held.length === 0 ? 'zero Bloxchain roles (OK)' : `HOLDS ${held.length} role(s) (FAIL)`}`);
  }

  const readiness = await checkDeskExecutionReadiness(guardController);
  log(formatFlowReadiness(readiness));
  log(`  - flowReadiness(transfer 0xa9059cbb): ${readiness.open ? 'OPEN' : 'NOT OPEN'}`);
  if (!readiness.open || !zeroRoleOk) throw new Error('Bloxchain post-migration checks failed (see above).');
}

async function main() {
  log('============================================================');
  log(' DarwinDesk: migrate:v2 (retire macro, add regime + USER_WALLET)');
  log('============================================================');

  ensureKeys();
  const accountAddress = await resolveBasicAccountAddress(createSepoliaPublicClient());
  log(`  BasicAccount: ${accountAddress}`);

  await sweepSepolia(accountAddress);
  const { userAccountId } = await sweepHedera();
  await probeAndSeed(userAccountId);
  await migrateEns();
  await migrateBloxchain(accountAddress);

  log('\n------------------------------------------------------------');
  log(' Migration complete. Transactions this run:');
  log(links.length ? links.map((l) => `  - ${l}`).join('\n') : '  (none: everything was already migrated)');
  if (envLinesAdded.length) {
    log(`\n Added to ${ENV_FILE}:`);
    log(envLinesAdded.map((l) => `  ${l}`).join('\n'));
  }
  log('\n Next: run `pnpm deploy:vercel` so Vercel gets the new env vars. Do NOT run `pnpm ens:bootstrap` until Prompt 2.');
  log('------------------------------------------------------------');
}

main().catch((err) => {
  console.error('\n[migrate:v2 FAILED]', err instanceof Error ? err.message : err);
  console.error('Every step is idempotent: fix the cause and re-run `pnpm migrate:v2`.');
  process.exit(1);
});
