import { NextResponse } from 'next/server';
import { getAgentProfile } from '@/lib/config/agents';
import { getPublicEnsConfig } from '@/lib/config/env';
import { buildAgentEndpoints } from '@/lib/ens/ensip26';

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
  const endpoints = buildAgentEndpoints(label, cfg.appBaseUrl);

  return NextResponse.json({
    name: profile.displayName,
    description: profile.strategySummary,
    url: endpoints.a2a,
    version: `${profile.generation}.0.0`,
    provider: {
      organization: 'DarwinDesk',
      url: cfg.appBaseUrl,
    },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    defaultInputModes: ['application/json', 'text/plain'],
    defaultOutputModes: ['application/json'],
    skills: profile.tools.map((tool) => ({
      id: tool,
      name: tool.replace(/_/g, ' '),
      description: `${profile.roleTitle}: ${profile.riskProfile}`,
      tags: ['defi', 'trading-desk', profile.baseRole, `gen-${profile.generation}`],
    })),
    ens: {
      name: ensName,
      chainId: 11155111,
      erc8004Registry: cfg.erc8004RegistryAddress,
      mcpEndpoint: endpoints.mcp,
    },
  });
}
