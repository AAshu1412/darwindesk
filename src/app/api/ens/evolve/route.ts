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

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { pruneLabel?: string; spawnLabel?: string };
    const pruneLabel = body.pruneLabel?.trim().toLowerCase();
    if (!pruneLabel) {
      return NextResponse.json({ error: 'Missing pruneLabel' }, { status: 400 });
    }
    const spawnLabel = body.spawnLabel?.trim().toLowerCase() || nextGenerationLabel(pruneLabel);

    const cfg = getPublicEnsConfig();
    const client = createSepoliaPublicClient(cfg.sepoliaRpcUrl);

    const pruned = await pruneAgentSubname(pruneLabel);
    const spawned = await spawnAgentSubname({ label: spawnLabel });

    const [resolvedAddress, resolvedSignal] = await Promise.all([
      safeGetEnsAddress(client, spawned.fullName),
      safeGetEnsText(client, spawned.fullName, 'darwindesk.signal'),
    ]);

    return NextResponse.json({
      pruned: {
        ...pruned,
        revokedUrl: pruned.revokedResolverRolesTxHash
          ? sepoliaTxUrl(pruned.revokedResolverRolesTxHash)
          : null,
        unregisterUrl: sepoliaTxUrl(pruned.unregisterTxHash),
      },
      spawned: {
        label: spawned.label,
        fullName: spawned.fullName,
        agentAddress: spawned.agentAddress,
        resolverAddress: spawned.resolverAddress,
        erc8004AgentId: spawned.erc8004AgentId.toString(),
        deployResolverUrl: sepoliaTxUrl(spawned.deployResolverTxHash),
        grantRolesUrl: sepoliaTxUrl(spawned.grantRolesTxHash),
        registerSubnameUrl: sepoliaTxUrl(spawned.registerSubnameTxHash),
        resolvedAddress,
        resolvedSignal,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Evolution failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
