/**
 * Single source of truth for the DarwinDesk agent roster, non-agent actors and fixed policy constants.
 * Scripts, libs, API routes and UI should import from here instead of hard-coding agent names.
 */
import { FIXED_INSTANT_TRADE_CAP_HBAR } from './tokens';

export type BloxchainAgentRole = 'NONE' | 'BROADCASTER' | 'RISK_APPROVER';
export type FleetAgentId = 'regime' | 'momentum' | 'contrarian' | 'risk';

export interface FleetAgent {
  id: FleetAgentId;
  label: string;
  ensSubname: string;
  envPrivateKeyName: string;
  roleTitle: string;
  strategyDescription: string;
  ensEditableKeys: readonly string[];
  bloxchainRole: BloxchainAgentRole;
}

const ENS_EDITABLE_KEYS = ['darwindesk.signal', 'darwindesk.pnl'] as const;

export const FLEET_AGENTS: readonly FleetAgent[] = [
  {
    id: 'regime',
    label: 'regime',
    ensSubname: 'regime',
    envPrivateKeyName: 'AGENT_REGIME_PRIVATE_KEY',
    roleTitle: 'Market Regime Analyst',
    strategyDescription: 'Market regime, BTC/ETH liquidity, 24h flows and big-picture headlines.',
    ensEditableKeys: ENS_EDITABLE_KEYS,
    bloxchainRole: 'NONE',
  },
  {
    id: 'momentum',
    label: 'momentum',
    ensSubname: 'momentum',
    envPrivateKeyName: 'AGENT_MOMENTUM_PRIVATE_KEY',
    roleTitle: 'Momentum Alpha',
    strategyDescription: 'Breakout trend strength, 24h change, volume confirmation and SaucerSwap liquidity.',
    ensEditableKeys: ENS_EDITABLE_KEYS,
    bloxchainRole: 'BROADCASTER',
  },
  {
    id: 'contrarian',
    label: 'contrarian',
    ensSubname: 'contrarian',
    envPrivateKeyName: 'AGENT_CONTRARIAN_PRIVATE_KEY',
    roleTitle: 'Contrarian Mean-Revert',
    strategyDescription: 'Challenges crowded positioning, extreme moves and hype headlines.',
    ensEditableKeys: ENS_EDITABLE_KEYS,
    bloxchainRole: 'NONE',
  },
  {
    id: 'risk',
    label: 'risk',
    ensSubname: 'risk',
    envPrivateKeyName: 'AGENT_RISK_PRIVATE_KEY',
    roleTitle: 'Risk & Treasury Guardian',
    strategyDescription: 'Volatility, slippage and position-size caps; signs approvals and cancels holds.',
    ensEditableKeys: ENS_EDITABLE_KEYS,
    bloxchainRole: 'RISK_APPROVER',
  },
];

/** Agents removed from the fleet; kept only so migrations can sweep and prune them. */
export const RETIRED_AGENTS = ['macro'] as const;

export const FLEET_ACTORS = {
  USER_WALLET: {
    id: 'user',
    envPrivateKeyName: 'USER_WALLET_PRIVATE_KEY',
    description:
      'Human trader wallet: holds HBAR/SAUCE/USDC, pays Blocky402 x402 intel fees, executes SaucerSwap swaps, holds DESK_REQUESTER on the Bloxchain vault.',
  },
  DESK_OWNER: {
    id: 'owner',
    envPrivateKeyName: 'DESK_OWNER_PRIVATE_KEY',
    description: 'Owns darwindesk.eth and the Bloxchain vault; receives x402 intel payments (payTo).',
  },
} as const;

export interface DeskPolicy {
  /** Legacy flag retained as fixed false (kill switch removed). */
  paused: boolean;
  /** Fixed instant trade cap (0.15 HBAR); larger consensus escalates to a vault hold. */
  maxInstantTradeHbar: number;
  minCap: number;
  maxCap: number;
  /** Vault requests at/above this many tokens route to the 24h timelock hold. */
  vaultAutoHoldThreshold: number;
  autoPruneConsecutiveMisses: number;
  autoPruneScoreFloor: number;
}

export const DEFAULT_OWNER_POLICY: DeskPolicy = {
  paused: false,
  maxInstantTradeHbar: FIXED_INSTANT_TRADE_CAP_HBAR,
  minCap: 0.05,
  maxCap: 0.25,
  vaultAutoHoldThreshold: 0.3,
  autoPruneConsecutiveMisses: 3,
  autoPruneScoreFloor: -2,
};

export function getFleetAgent(id: string): FleetAgent | undefined {
  return FLEET_AGENTS.find((a) => a.id === id);
}

/** Fleet agents with zero Bloxchain roles: callers that must revert with NoPermission. */
export const ROGUE_CALLERS = FLEET_AGENTS.filter((a) => a.bloxchainRole === 'NONE').map((a) => a.id);

export function getAgentsWithBloxchainRole(role: BloxchainAgentRole): FleetAgent[] {
  return FLEET_AGENTS.filter((a) => a.bloxchainRole === role);
}
