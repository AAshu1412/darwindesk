import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { sepoliaTxUrl } from '../../src/lib/ens/addresses';
import { createSepoliaPublicClient } from '../../src/lib/ens/clients';
import { getPublicEnsConfig } from '../../src/lib/config/env';
import {
  nextGenerationLabel,
  pruneAgentSubname,
  spawnAgentSubname,
} from '../../src/lib/ens/fleet';
import { safeGetEnsAddress, safeGetEnsText } from '../../src/lib/ens/resolver';

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim().toLowerCase();
  }
  return undefined;
}

async function main() {
  const pruneLabel = readArg('--prune') || 'momentum';
  const spawnLabel = readArg('--spawn') || nextGenerationLabel(pruneLabel);

  const cfg = getPublicEnsConfig();
  const client = createSepoliaPublicClient(cfg.sepoliaRpcUrl);

  console.log('\n============================================================');
  console.log(' DarwinDesk — Live ENSv2 Evolutionary Prune & Spawn');
  console.log('============================================================');
  console.log(`Pruning : ${pruneLabel}.${cfg.parentDomain}`);
  console.log(`Spawning: ${spawnLabel}.${cfg.parentDomain}\n`);

  const pruned = await pruneAgentSubname(pruneLabel);
  if (pruned.alreadyUnregistered) {
    console.log(`  Already unregistered: ${pruned.fullName}`);
  } else {
    if (pruned.revokedResolverRolesTxHash) {
      console.log(`  Revoked EAC Roles : ${sepoliaTxUrl(pruned.revokedResolverRolesTxHash)}`);
    }
    if (pruned.unregisterTxHash) {
      console.log(`  Unregistered Token: ${sepoliaTxUrl(pruned.unregisterTxHash)}`);
    }
  }

  const spawned = await spawnAgentSubname({ label: spawnLabel });
  console.log(`\n${spawned.alreadyRegistered ? 'Already registered' : 'Spawned'} ${spawned.fullName}:`);
  console.log(
    `  New Resolver Proxy : ${spawned.resolverAddress}${spawned.deployResolverTxHash ? ` (${sepoliaTxUrl(spawned.deployResolverTxHash)})` : ''}`,
  );
  if (spawned.grantRolesTxHash) {
    console.log(`  Scoped EAC Grants  : ${sepoliaTxUrl(spawned.grantRolesTxHash)}`);
  }
  if (spawned.registerSubnameTxHash) {
    console.log(`  Subname Registered : ${sepoliaTxUrl(spawned.registerSubnameTxHash)}`);
  }
  console.log(`  ERC-8004 Token ID  : #${spawned.erc8004AgentId.toString()}`);

  const [resolvedAddr, resolvedSig] = await Promise.all([
    safeGetEnsAddress(client, spawned.fullName),
    safeGetEnsText(client, spawned.fullName, 'darwindesk.signal'),
  ]);

  console.log(`\nLive Universal Resolver V2 Check (${spawned.fullName}):`);
  console.log(`  Address : ${resolvedAddr}`);
  console.log(`  Signal  : ${resolvedSig}\n`);
}

main().catch((err) => {
  console.error('\nEvolution failed:', err);
  process.exit(1);
});
