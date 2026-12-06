import { NextResponse } from 'next/server';
import { getPublicEnsConfig } from '@/lib/config/env';
import { sepoliaTxUrl } from '@/lib/ens/addresses';
import { createSepoliaPublicClient } from '@/lib/ens/clients';
import {
  nextGenerationLabel,
  pruneAgentSubname,
  spawnAgentSubname,
} from '@/lib/ens/fleet';
import { safeGetEnsAddress, safeGetEnsText } from '@/lib/ens/resolver';
import { getFleetAgent } from '@/lib/config/fleet';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Evolutionary Prune & Spawn on Ethereum Sepolia (supports 2-step `prune` -> `spawn` or single `both`).
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { pruneLabel?: string; spawnLabel?: string; step?: string };
    const pruneLabel = body.pruneLabel?.trim().toLowerCase();
    if (!pruneLabel) {
      return NextResponse.json({ error: 'Missing pruneLabel' }, { status: 400 });
    }
    if (!getFleetAgent(pruneLabel.replace(/-v\d+$/, ''))) {
      return NextResponse.json({ error: `${pruneLabel} is not a fleet agent` }, { status: 400 });
    }
    const step = body.step === 'prune' || body.step === 'spawn' ? body.step : 'both';
    const spawnLabel = body.spawnLabel?.trim().toLowerCase() || nextGenerationLabel(pruneLabel);

    const cfg = getPublicEnsConfig();
    const client = createSepoliaPublicClient(cfg.sepoliaRpcUrl);

    const pruned = step === 'spawn' ? null : await pruneAgentSubname(pruneLabel);
    const spawned = step === 'prune' ? null : await spawnAgentSubname({ label: spawnLabel });

    const [resolvedAddress, resolvedSignal] = spawned
      ? await Promise.all([
          safeGetEnsAddress(client, spawned.fullName),
          safeGetEnsText(client, spawned.fullName, 'darwindesk.signal'),
        ])
      : [null, null];

    return NextResponse.json({
      step,
      spawnLabel,
      pruned: pruned && {
        ...pruned,
        revokedUrl: pruned.revokedResolverRolesTxHash
          ? sepoliaTxUrl(pruned.revokedResolverRolesTxHash)
          : null,
        unregisterUrl: pruned.unregisterTxHash ? sepoliaTxUrl(pruned.unregisterTxHash) : null,
      },
      spawned: spawned && {
        label: spawned.label,
        fullName: spawned.fullName,
        agentAddress: spawned.agentAddress,
        resolverAddress: spawned.resolverAddress,
        erc8004AgentId: spawned.erc8004AgentId.toString(),
        alreadyRegistered: spawned.alreadyRegistered,
        deployResolverUrl: spawned.deployResolverTxHash
          ? sepoliaTxUrl(spawned.deployResolverTxHash)
          : null,
        grantRolesUrl: spawned.grantRolesTxHash ? sepoliaTxUrl(spawned.grantRolesTxHash) : null,
        registerSubnameUrl: spawned.registerSubnameTxHash
          ? sepoliaTxUrl(spawned.registerSubnameTxHash)
          : null,
        resolvedAddress,
        resolvedSignal,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Evolution failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
