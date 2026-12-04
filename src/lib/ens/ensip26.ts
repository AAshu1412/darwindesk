import { Address } from 'viem';
import { AgentProfile } from '../config/agents';
import { buildEnsip25Key } from './ensip25';

export interface Ensip26Endpoints {
  mcp: string;
  a2a: string;
  web: string;
}

export function buildAgentEndpoints(label: string, appBaseUrl: string): Ensip26Endpoints {
  const base = appBaseUrl.replace(/\/+$/, '');
  const slug = encodeURIComponent(label.toLowerCase());
  return {
    mcp: `${base}/api/agents/${slug}/mcp`,
    a2a: `${base}/api/agents/${slug}/a2a`,
    web: `${base}/?agent=${slug}`,
  };
}

export function buildAgentContext(params: {
  profile: AgentProfile;
  ensName: string;
  appBaseUrl: string;
  erc8004Registry: Address;
  erc8004ChainId: bigint;
  erc8004AgentId?: bigint;
}): string {
  const { profile, ensName, appBaseUrl, erc8004Registry, erc8004ChainId, erc8004AgentId } = params;
  const endpoints = buildAgentEndpoints(profile.label, appBaseUrl);
  const regLine =
    erc8004AgentId !== undefined
      ? `- ENSIP-25 Key: \`${buildEnsip25Key(erc8004ChainId, erc8004Registry, erc8004AgentId)}\``
      : `- ERC-8004 Registry: \`${erc8004Registry}\` (Chain ${erc8004ChainId.toString()})`;

  return [
    `# ${profile.displayName} (${ensName})`,
    ``,
    `**Role:** ${profile.roleTitle} (Generation ${profile.generation})`,
    `**Strategy:** ${profile.strategySummary}`,
    `**Risk Profile:** ${profile.riskProfile}`,
    ``,
    `## Discovery & Verification`,
    regLine,
    `- MCP Endpoint (\`agent-endpoint[mcp]\`): ${endpoints.mcp}`,
    `- A2A Endpoint (\`agent-endpoint[a2a]\`): ${endpoints.a2a}`,
    `- Web Explorer (\`agent-endpoint[web]\`): ${endpoints.web}`,
  ].join('\n');
}
