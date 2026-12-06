import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { resolveBasicAccountAddress } from '../../src/lib/bloxchain/clients';
import {
  cancelHoldRequest,
  executeAllowedTrade,
  simulateAndProveRejectedAction,
  submitHoldRequest,
} from '../../src/lib/bloxchain/operations';
import { createSepoliaPublicClient } from '../../src/lib/ens/clients';

async function main() {
  const publicClient = createSepoliaPublicClient();
  const accountAddress = await resolveBasicAccountAddress(publicClient);

  console.log('\n============================================================');
  console.log(' DarwinDesk — Phase 2: Live Sepolia Guardrail Verification');
  console.log('============================================================');
  console.log(`Treasury BasicAccount: ${accountAddress}\n`);

  // 1. Allowed Consensus Trade (Meta-Tx: risk signs EIP-712, momentum broadcasts)
  console.log('[Test 1] Allowed Consensus Trade: risk signs 5 MockUSDC transfer, momentum broadcasts...');
  const allowed = await executeAllowedTrade({
    accountAddress,
    amount: '5',
  });
  console.log(`  PASS -> Tx confirmed: ${allowed.txHash}`);
  console.log(`       Explorer: ${allowed.explorerUrl}`);
  console.log(
    `       Treasury MockUSDC: ${allowed.treasuryBalanceBefore} -> ${allowed.treasuryBalanceAfter}\n`,
  );

  // 2a. Rejected Rogue Target Attack (MockDAI is NOT whitelisted)
  console.log(
    '[Test 2a] Rogue Target Attack: USER_WALLET attempts transfer against non-whitelisted MockDAI (broadcasting revert proof)...',
  );
  const rogueTarget = await simulateAndProveRejectedAction({
    accountAddress,
    mode: 'rogue-target',
    amount: '25',
    broadcast: true,
  });
  console.log(`  PASS (Blocked) -> Error: ${rogueTarget.errorName}`);
  console.log(`       Explanation: ${rogueTarget.explanation}`);
  if (rogueTarget.explorerUrl) {
    console.log(
      `       On-chain revert proof (${rogueTarget.onChainReceiptStatus}): ${rogueTarget.explorerUrl}\n`,
    );
  }

  // 2b. Rejected Unauthorized Caller (contrarian holds zero execution roles)
  console.log(
    '[Test 2b] Unauthorized Caller Attack: regime attempts MockUSDC transfer without RBAC role...',
  );
  const unauthCaller = await simulateAndProveRejectedAction({
    accountAddress,
    mode: 'unauthorized-caller',
    caller: 'regime',
    amount: '25',
    broadcast: true,
  });
  console.log(`  PASS (Blocked) -> Error: ${unauthCaller.errorName}`);
  console.log(`       Explanation: ${unauthCaller.explanation}`);
  if (unauthCaller.explorerUrl) {
    console.log(
      `       On-chain revert proof (${unauthCaller.onChainReceiptStatus}): ${unauthCaller.explorerUrl}\n`,
    );
  }

  // 3. Review-Before-Settle Timelock Hold + Risk Cancellation
  console.log('[Test 3] Review Hold & Cancel: USER_WALLET submits 10 MockUSDC into 86,400s timelock, risk cancels...');
  const hold = await submitHoldRequest({
    accountAddress,
    amount: '10',
  });
  console.log(`  Held txId=${hold.txId} (releaseAt=${hold.releaseAtIso})`);
  console.log(`       Hold Tx: ${hold.explorerUrl}`);

  const cancelled = await cancelHoldRequest({
    accountAddress,
    txId: hold.txId,
  });
  console.log(`  PASS (Cancelled) -> txId=${cancelled.txId} cancelled by ${cancelled.cancelledByEnsName}`);
  console.log(`       Cancel Tx: ${cancelled.explorerUrl}\n`);

  console.log('ALL BLOXCHAIN GUARDRAIL CHECKS PASSED ON SEPOLIA!\n');
}

main().catch((err) => {
  console.error('\n[blox:verify FAILED]', err);
  process.exit(1);
});
