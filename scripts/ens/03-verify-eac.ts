import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { getPublicEnsConfig } from '../../src/lib/config/env';
import {
  executeAllowedSignalUpdate,
  simulateTamperAttack,
} from '../../src/lib/ens/fleet';
import { safeGetEnsText } from '../../src/lib/ens/resolver';
import { createSepoliaPublicClient } from '../../src/lib/ens/clients';

async function main() {
  const cfg = getPublicEnsConfig();
  const client = createSepoliaPublicClient(cfg.sepoliaRpcUrl);

  console.log('\n============================================================');
  console.log(' DarwinDesk — Live Sepolia ENSv2 EAC Verification');
  console.log('============================================================');
  console.log(`Parent Domain: ${cfg.parentDomain}\n`);

  // 1. Allowed Write: `regime` updates its own `darwindesk.signal`
  console.log('[Test 1] Allowed Write: regime updates regime.<domain> "darwindesk.signal"...');
  const signalText = `VERIFIED EAC UPDATE (${new Date().toISOString()}) | REGIME: risk-on`;
  const allowed = await executeAllowedSignalUpdate({
    label: 'regime',
    signalText,
  });
  console.log(`  PASS -> Tx confirmed: ${allowed.txHash}`);
  console.log(`       Etherscan: ${allowed.etherscanUrl}`);

  const resolvedBack = await safeGetEnsText(client, allowed.fullName, 'darwindesk.signal');
  console.log(`       Universal Resolver V2 read-back: "${resolvedBack}"`);
  if (resolvedBack !== signalText) {
    throw new Error(`Read-back mismatch! Expected "${signalText}", got "${resolvedBack}"`);
  }

  // 2. Unauthorized Cross-Agent Write: `regime` tries to overwrite `contrarian.<domain>`'s `darwindesk.pnl`
  console.log(
    '\n[Test 2] Unauthorized Cross-Agent Tamper: regime tries to write contrarian.<domain> "darwindesk.pnl"...',
  );
  const crossTamper = await simulateTamperAttack({
    attackerLabel: 'regime',
    targetLabel: 'contrarian',
    key: 'darwindesk.pnl',
    value: '+9999% FAKE_PNL',
  });
  if (!crossTamper.blocked) {
    throw new Error('SECURITY FAILURE: Cross-agent write was NOT blocked by EAC!');
  }
  console.log(`  PASS (Blocked on-chain by EAC) -> ${crossTamper.revert.summary}`);
  console.log(`       Target Resolver: ${crossTamper.resolverUrl}`);

  // 3. Unauthorized Protected-Key Write: `regime` tries to overwrite its own `agent-context`
  console.log(
    '\n[Test 3] Unauthorized Protected-Key Tamper: regime tries to overwrite its own "agent-context"...',
  );
  const selfTamper = await simulateTamperAttack({
    attackerLabel: 'regime',
    targetLabel: 'regime',
    key: 'agent-context',
    value: 'HIJACKED CONTEXT',
  });
  if (!selfTamper.blocked) {
    throw new Error('SECURITY FAILURE: Protected key write was NOT blocked by EAC!');
  }
  console.log(`  PASS (Blocked on-chain by EAC) -> ${selfTamper.revert.summary}`);

  console.log('\nAll 3 live Sepolia ENSv2 EAC checks PASSED.\n');
}

main().catch((err) => {
  console.error('\nEAC verification failed:', err);
  process.exit(1);
});
