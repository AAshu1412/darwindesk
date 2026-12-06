import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { assertOwnedAccount, BasicFactory } from '@bloxchain/sdk';
import { formatEther, formatUnits, parseEther, parseUnits } from 'viem';
import { createBasicFactoryClient } from '../../src/lib/bloxchain/clients';
import {
  getConfiguredBloxchainCloneIndex,
  getOfficialSepoliaBloxchainConfig,
  MINIMUM_TIMELOCK_SECONDS,
  resolveDeskBloxchainActors,
} from '../../src/lib/bloxchain/config';
import { getDeskOwnerPrivateKey } from '../../src/lib/config/env';
import { FLEET_AGENTS } from '../../src/lib/config/fleet';
import { MOCK_ERC20_ABI } from '../../src/lib/ens/abis';
import { SEPOLIA_ENSV2_ADDRESSES, sepoliaAddressUrl, sepoliaTxUrl } from '../../src/lib/ens/addresses';
import { createSepoliaPublicClient, createSepoliaWalletClient } from '../../src/lib/ens/clients';

const GAS_TOPUP_THRESHOLD = parseEther('0.02');
const GAS_TARGET_BALANCE = parseEther('0.03');

async function main() {
  const publicClient = createSepoliaPublicClient();
  const ownerKey = getDeskOwnerPrivateKey();
  const ownerWallet = createSepoliaWalletClient(ownerKey);
  const actors = resolveDeskBloxchainActors();
  const cfg = getOfficialSepoliaBloxchainConfig();
  const index = getConfiguredBloxchainCloneIndex();

  console.log('\n============================================================');
  console.log(' DarwinDesk — Phase 2: Deploy Official Bloxchain BasicAccount');
  console.log('============================================================');
  console.log(`Network: Sepolia (chainId=${cfg.chainId})`);
  console.log(`Official BasicFactory: ${cfg.basicFactory}`);
  console.log(`Pinned BasicAccount Impl: ${cfg.basicAccountImplementation}`);
  console.log(`Send Gas Limit: ${cfg.sendGasLimit.toString()}`);
  console.log(`DESK_OWNER (initialOwner): ${actors.owner.address}`);
  console.log(`BROADCASTER (${actors.momentum.ensName}): ${actors.momentum.address}`);
  console.log(`RECOVERY (${actors.risk.ensName}): ${actors.risk.address}`);
  console.log(`Clone Index: ${index.toString()}\n`);

  // Safeguard #3: Ensure all 4 agent wallets hold at least 0.02 Sepolia ETH (top up to 0.03 ETH)
  console.log('[1/3] Checking Sepolia ETH gas balances for agent wallets...');
  const agentIdentities = FLEET_AGENTS.map((a) => actors[a.id]);
  for (const agent of agentIdentities) {
    const balance = await publicClient.getBalance({ address: agent.address });
    if (balance < GAS_TOPUP_THRESHOLD) {
      const delta = GAS_TARGET_BALANCE - balance;
      console.log(
        `  -> ${agent.ensName} balance ${formatEther(balance)} ETH < 0.02 ETH; topping up +${formatEther(delta)} ETH...`,
      );
      const txHash = await ownerWallet.sendTransaction({
        to: agent.address,
        value: delta,
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      console.log(`     Top-up confirmed: ${sepoliaTxUrl(txHash)}`);
    } else {
      console.log(`  -> ${agent.ensName}: ${formatEther(balance)} ETH (OK)`);
    }
  }

  // Deterministic CREATE2 clone via official BasicFactory
  console.log('\n[2/3] Checking / minting deterministic official BasicAccount...');
  const factory = createBasicFactoryClient(publicClient, ownerWallet);
  const predicted = BasicFactory.computeCloneAddress(
    cfg.basicFactory,
    cfg.basicAccountImplementation,
    {
      deployer: actors.owner.address,
      initialOwner: actors.owner.address,
      index,
    },
  );

  let accountAddress = predicted;
  const alreadyCloned = await factory.isClone(predicted);
  if (alreadyCloned) {
    console.log(`  -> Existing BasicAccount clone found at ${predicted}`);
  } else {
    console.log(`  -> Minting new deterministic BasicAccount at ${predicted}...`);
    const res = await factory.cloneBloxDeterministic(
      {
        initialOwner: actors.owner.address,
        broadcaster: actors.momentum.address,
        recovery: actors.risk.address,
        timeLockPeriodSec: MINIMUM_TIMELOCK_SECONDS,
        index,
      },
      {
        from: actors.owner.address,
        gas: cfg.sendGasLimit,
        simulationMode: 'warn-only',
      },
    );
    const receipt = await res.wait();
    const clonedAddr = factory.cloneAddressFromReceipt(receipt);
    accountAddress = clonedAddr ?? predicted;
    console.log(`  -> BasicAccount minted! Tx: ${sepoliaTxUrl(res.hash)}`);
  }

  const verifiedOwner = await assertOwnedAccount(publicClient, accountAddress, actors.owner.address);
  console.log(`  -> Verified owner(): ${verifiedOwner}`);
  console.log(`  -> Account Explorer: ${sepoliaAddressUrl(accountAddress)}`);

  // Fund treasury BasicAccount with free Sepolia MockUSDC
  console.log('\n[3/3] Checking BasicAccount MockUSDC treasury balance...');
  const currentUsdc = await publicClient.readContract({
    address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
    abi: MOCK_ERC20_ABI,
    functionName: 'balanceOf',
    args: [accountAddress],
  });

  const minBalance = parseUnits('100', 6);
  if (currentUsdc < minBalance) {
    const mintAmount = parseUnits('1000', 6);
    console.log(
      `  -> MockUSDC balance (${formatUnits(currentUsdc, 6)}) < 100; minting 1,000 MockUSDC to treasury...`,
    );
    const mintHash = await ownerWallet.writeContract({
      address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
      abi: MOCK_ERC20_ABI,
      functionName: 'mint',
      args: [accountAddress, mintAmount],
    });
    await publicClient.waitForTransactionReceipt({ hash: mintHash });
    console.log(`     Minted 1,000 MockUSDC: ${sepoliaTxUrl(mintHash)}`);
  } else {
    console.log(`  -> Treasury MockUSDC balance: ${formatUnits(currentUsdc, 6)} MockUSDC (OK)`);
  }

  console.log('\n------------------------------------------------------------');
  console.log('Add/update this in your .env.local:');
  console.log(`BLOXCHAIN_ACCOUNT_ADDRESS=${accountAddress}`);
  console.log('------------------------------------------------------------\n');
}

main().catch((err) => {
  console.error('\n[blox:deploy FAILED]', err);
  process.exit(1);
});
