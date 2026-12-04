import type { GlyphKind } from './viz';

export type AgentRoleKey = 'macro' | 'momentum' | 'contrarian' | 'risk';

export const AGENT_ROLES: AgentRoleKey[] = ['macro', 'momentum', 'contrarian', 'risk'];

/** Each specialist agent owns one Bauhaus primitive. Identity = shape, never hue. */
export const ROLE_IDENTITY: Record<
  AgentRoleKey,
  { shape: GlyphKind; title: string; style: string; brand: string }
> = {
  macro: { shape: 'circle', title: 'Macro Strategist', style: 'Regime & BTC/ETH Catalysts', brand: 'bg-bau-blue' },
  momentum: { shape: 'triangle', title: 'Momentum Alpha', style: 'Breakout & Liquidity Flows', brand: 'bg-bau-yellow' },
  contrarian: { shape: 'square', title: 'Contrarian Revert', style: 'Crowding & Mean-Reversion', brand: 'bg-bau-red' },
  risk: { shape: 'half', title: 'Risk Guardian', style: 'Volatility & Treasury Caps', brand: 'bg-fg' },
};

const FALLBACK_IDENTITY = {
  shape: 'circle' as GlyphKind,
  title: 'Specialist Agent',
  style: 'Evolved Strategy',
  brand: 'bg-fg',
};

export function roleIdentity(role: string) {
  return (ROLE_IDENTITY as Record<string, (typeof ROLE_IDENTITY)[AgentRoleKey]>)[role] ?? FALLBACK_IDENTITY;
}
