import { FLEET_AGENTS, type FleetAgentId } from '@/lib/config/fleet';
import type { GlyphKind } from './viz';

export type AgentRoleKey = FleetAgentId;

export const AGENT_ROLES: AgentRoleKey[] = FLEET_AGENTS.map((a) => a.id);

const VISUALS: Record<FleetAgentId, { shape: GlyphKind; style: string; brand: string }> = {
  regime: { shape: 'circle', style: 'Regime, Liquidity & 24h Flows', brand: 'bg-bau-blue' },
  momentum: { shape: 'triangle', style: 'Breakout & Liquidity Flows', brand: 'bg-bau-yellow' },
  contrarian: { shape: 'square', style: 'Crowding & Mean-Reversion', brand: 'bg-bau-red' },
  risk: { shape: 'half', style: 'Volatility & Treasury Caps', brand: 'bg-fg' },
};

/** Each specialist agent owns one Bauhaus primitive. Identity = shape, never hue. Titles come from fleet.ts. */
export const ROLE_IDENTITY = Object.fromEntries(
  FLEET_AGENTS.map((a) => [a.id, { ...VISUALS[a.id], title: a.roleTitle }]),
) as Record<AgentRoleKey, { shape: GlyphKind; title: string; style: string; brand: string }>;

const FALLBACK_IDENTITY = {
  shape: 'circle' as GlyphKind,
  title: 'Specialist Agent',
  style: 'Evolved Strategy',
  brand: 'bg-fg',
};

export function roleIdentity(role: string) {
  return (ROLE_IDENTITY as Record<string, (typeof ROLE_IDENTITY)[AgentRoleKey]>)[role.replace(/-v\d+$/, '')] ?? FALLBACK_IDENTITY;
}
