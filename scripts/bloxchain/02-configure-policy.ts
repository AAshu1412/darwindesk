import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { explainError, formatFlowReadiness } from '@bloxchain/sdk';
import { ALL_ERROR_ABI } from '@bloxchain/sdk/abi';
import { resolveBasicAccountAddress } from '../../src/lib/bloxchain/clients';
import { getTreasuryState } from '../../src/lib/bloxchain/operations';
import { configureDeskPolicy } from '../../src/lib/bloxchain/policy';
import { sepoliaAddressUrl, sepoliaTxUrl } from '../../src/lib/ens/addresses';
import { createSepoliaPublicClient } from '../../src/lib/ens/clients';

async function main() {
  const publicClient = createSepoliaPublicClient();
  const accountAddress = await resolveBasicAccountAddress(publicClient);

  console.log('\n============================================================');
  console.log(' DarwinDesk — Phase 2: Configure GuardController & RuntimeRBAC');
  console.log('============================================================');
  console.log(`Treasury BasicAccount: ${accountAddress}`);
  console.log(`Explorer: ${sepoliaAddressUrl(accountAddress)}\n`);

  const report = await configureDeskPolicy(accountAddress);

  if (report.whitelist.changed && report.whitelist.txHash) {
    console.log(
      `[Whitelist] Updated MockUSDC target allowlist (gasUsed=${report.whitelist.gasUsed ?? 'n/a'}/${report.whitelist.outerGas ?? 'n/a'}) -> ${sepoliaTxUrl(report.whitelist.txHash)}`,
    );
  } else {
    console.log('[Whitelist] MockUSDC already whitelisted for ERC20_TRANSFER_SELECTOR (no changes).');
  }

  if (report.roles.changed && report.roles.batches && report.roles.batches.length > 0) {
    console.log(
      `[RuntimeRBAC] Executed ${report.roles.actionsCount} role config actions across ${report.roles.batches.length} batch(es):`,
    );
    for (const batch of report.roles.batches) {
      console.log(
        `  Batch #${batch.batchIndex} (${batch.actionsCount} actions, gasUsed=${batch.gasUsed}/${batch.outerGas}): ${sepoliaTxUrl(batch.txHash)}`,
      );
    }
  } else if (report.roles.changed && report.roles.txHash) {
    console.log(
      `[RuntimeRBAC] Executed ${report.roles.actionsCount} role config actions -> ${sepoliaTxUrl(report.roles.txHash)}`,
    );
  } else {
    console.log('[RuntimeRBAC] Roles & permissions already match policy (no changes).');
  }

  console.log('\n[FlowReadiness Report]');
  console.log(formatFlowReadiness(report.readiness));

  const state = await getTreasuryState(accountAddress);
  console.log('\n[Live Role & Identity Matrix]');
  for (const role of state.roles) {
    const members = role.members.map((m) => `${m.ensName} (${m.address})`).join(', ') || '(none)';
    console.log(`  - ${role.roleName}${role.isProtected ? ' [PROTECTED]' : ''}: ${members}`);
    for (const p of role.permissions) {
      console.log(`      selector=${p.functionSelector} actions=[${p.actions.join(', ')}]`);
    }
  }
  console.log(
    `  - ${state.contrarianStatus.ensName} (${state.contrarianStatus.address}): roles=${state.contrarianStatus.assignedRoleCount} (${state.contrarianStatus.note})\n`,
  );

  if (!report.readiness.open) {
    throw new Error('Bloxchain flowReadiness is not open after configuration!');
  }
}

main().catch((err) => {
  const explained = explainError(err, { abi: ALL_ERROR_ABI });
  console.error('\n[blox:configure FAILED]', explained.errorName, explained.message);
  console.error(err);
  process.exit(1);
});
