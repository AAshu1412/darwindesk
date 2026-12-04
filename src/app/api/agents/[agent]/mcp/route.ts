import { NextResponse } from 'next/server';
import { getAgentProfile } from '@/lib/config/agents';
import { getPublicEnsConfig } from '@/lib/config/env';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ agent: string }> },
) {
  const { agent } = await context.params;
  const label = decodeURIComponent(agent).toLowerCase().trim();
  const profile = getAgentProfile(label);
  const cfg = getPublicEnsConfig();
  const ensName = `${label}.${cfg.parentDomain}`;

  return NextResponse.json({
    protocolVersion: '2025-03-26',
    serverInfo: {
      name: `darwindesk-${label}-mcp`,
      title: profile.displayName,
      version: `1.${profile.generation}.0`,
      ensName,
    },
    capabilities: {
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
    },
    tools: profile.tools.map((toolName) => ({
      name: toolName,
      description: `${profile.roleTitle} capability for ${ensName}`,
      inputSchema: {
        type: 'object',
        properties: {
          assetPair: { type: 'string', description: 'Market pair (e.g. ETH/USD, HBAR/USD)' },
          horizon: { type: 'string', description: 'Time horizon (e.g. 1h, 24h, 7d)' },
        },
      },
    })),
    identity: {
      ensName,
      parentDomain: cfg.parentDomain,
      chainId: 11155111,
      erc8004Registry: cfg.erc8004RegistryAddress,
    },
  });
}
