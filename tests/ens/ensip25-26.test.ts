import { describe, expect, it } from 'vitest';
import { buildEnsip25Key, parseEnsip25Key } from '@/lib/ens/ensip25';
import { buildAgentContext, buildAgentEndpoints } from '@/lib/ens/ensip26';
import { getAgentProfile } from '@/lib/config/agents';

describe('ENSIP-25 & ENSIP-26 helpers', () => {
  it('builds and parses the exact ENSIP-25 Ethereum mainnet example key', () => {
    const key = buildEnsip25Key(1n, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432', 167n);
    expect(key).toBe(
      'agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]',
    );

    const parsed = parseEnsip25Key(key);
    expect(parsed).toMatchObject({
      chainId: 1n,
      registryAddress: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
      agentId: '167',
    });
  });

  it('rejects brackets in agentId per ENSIP-25', () => {
    expect(() =>
      buildEnsip25Key(11155111n, '0x8004A818BFB912233c491871b3d84c89A494BD9e', 'bad[1]'),
    ).toThrow();
  });

  it('builds ENSIP-26 endpoints and context referencing ENSIP-25 and APP_BASE_URL', () => {
    const endpoints = buildAgentEndpoints('momentum-v2', 'https://darwindesk.vercel.app/');
    expect(endpoints).toEqual({
      mcp: 'https://darwindesk.vercel.app/api/agents/momentum-v2/mcp',
      a2a: 'https://darwindesk.vercel.app/api/agents/momentum-v2/a2a',
      web: 'https://darwindesk.vercel.app/?agent=momentum-v2',
    });

    const profile = getAgentProfile('momentum-v2');
    expect(profile.generation).toBe(2);

    const ctx = buildAgentContext({
      profile,
      ensName: 'momentum-v2.darwindesk.eth',
      appBaseUrl: 'https://darwindesk.vercel.app',
      erc8004Registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
      erc8004ChainId: 11155111n,
      erc8004AgentId: 42n,
    });
    expect(ctx).toContain('momentum-v2.darwindesk.eth');
    expect(ctx).toContain('agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][42]');
    expect(ctx).toContain('https://darwindesk.vercel.app/api/agents/momentum-v2/mcp');
  });
});
