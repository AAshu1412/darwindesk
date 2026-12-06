export interface AgentProfile {
  label: string;
  baseRole: 'macro' | 'regime' | 'momentum' | 'contrarian' | 'risk';
  displayName: string;
  roleTitle: string;
  strategySummary: string;
  riskProfile: string;
  defaultSignal: string;
  defaultPnl: string;
  generation: number;
  tools: string[];
}

export const CORE_AGENT_PROFILES: Record<
  'macro' | 'regime' | 'momentum' | 'contrarian' | 'risk',
  AgentProfile
> = {
  regime: {
    label: 'regime',
    baseRole: 'regime',
    displayName: 'Market Regime Analyst',
    roleTitle: 'Regime, Liquidity & Flow Analyst',
    strategySummary:
      'Reads market regime, BTC/ETH liquidity, 24h flows and big-picture headlines to set the desk context. Zero Bloxchain permissions.',
    riskProfile: 'Context-setting only, 24h horizon, no treasury or execution authority.',
    defaultSignal: 'REGIME: neutral | awaiting first live round',
    defaultPnl: '0.00% | 0 rounds | 0W-0L',
    generation: 1,
    tools: ['classify_market_regime', 'read_liquidity_flows', 'publish_ens_signal'],
  },
  macro: {
    label: 'macro',
    baseRole: 'macro',
    displayName: 'Macro Strategist',
    roleTitle: 'Global Liquidity & Rates Analyst',
    strategySummary:
      'Monitors US Treasury yields, DXY, Fed liquidity, and BTC/ETH ETF flows to set directional macro regime bias.',
    riskProfile: 'Medium conviction, 24h-7d horizon, max 25% portfolio allocation per signal.',
    defaultSignal: 'NEUTRAL-BULLISH | DXY softening; ETH/BTC structural bid intact (conf: 0.71)',
    defaultPnl: '+0.00% (0 trades | Gen 1 baseline)',
    generation: 1,
    tools: ['fetch_macro_regime', 'evaluate_etf_flows', 'publish_ens_signal'],
  },
  momentum: {
    label: 'momentum',
    baseRole: 'momentum',
    displayName: 'Momentum Alpha',
    roleTitle: 'Trend & Breakout Execution Agent',
    strategySummary:
      'Tracks multi-timeframe breakout velocity, funding rates, and DEX volume surges on ETH and HBAR pairs.',
    riskProfile: 'Aggressive trend-following, 1h-24h horizon, strict trailing stop guardrails.',
    defaultSignal: 'LONG BIAS | Higher-low structure holding above 20-EMA (conf: 0.78)',
    defaultPnl: '+0.00% (0 trades | Gen 1 baseline)',
    generation: 1,
    tools: ['scan_orderflow_momentum', 'compute_breakout_score', 'publish_ens_signal'],
  },
  contrarian: {
    label: 'contrarian',
    baseRole: 'contrarian',
    displayName: 'Contrarian Mean-Revert',
    roleTitle: 'Crowded-Positioning & Sentiment Fade Agent',
    strategySummary:
      'Detects extreme perpetual funding, social euphoria/panic, and overextended RSI divergences to fade crowded consensus.',
    riskProfile: 'Counter-trend mean reversion, tight invalidation, max 15% sizing.',
    defaultSignal: 'CAUTIOUS | Crowded longs detected; watching liquidation cluster (conf: 0.64)',
    defaultPnl: '+0.00% (0 trades | Gen 1 baseline)',
    generation: 1,
    tools: ['detect_crowded_funding', 'score_sentiment_divergence', 'publish_ens_signal'],
  },
  risk: {
    label: 'risk',
    baseRole: 'risk',
    displayName: 'Risk & Treasury Guardian',
    roleTitle: 'Drawdown, Volatility & Policy Veto Agent',
    strategySummary:
      'Enforces portfolio VAR limits, slippage caps, and position concentration bounds before consensus trades hit treasury.',
    riskProfile: 'Defensive capital preservation, veto authority on excess drawdown or volatility spikes.',
    defaultSignal: 'GREEN | Realized vol within 30d bounds; treasury exposure approved (conf: 0.89)',
    defaultPnl: '+0.00% (0 vetoes | Gen 1 baseline)',
    generation: 1,
    tools: ['check_portfolio_var', 'validate_trade_guardrails', 'publish_ens_signal'],
  },
};

export const BASE_AGENT_LABELS = ['macro', 'momentum', 'contrarian', 'risk'] as const;

export function getCandidateAgentLabels(maxGeneration = 3): string[] {
  const candidates: string[] = [...BASE_AGENT_LABELS];
  for (let gen = 2; gen <= maxGeneration; gen++) {
    for (const base of BASE_AGENT_LABELS) {
      candidates.push(`${base}-v${gen}`);
    }
  }
  return candidates;
}

export function getAgentProfile(label: string): AgentProfile {
  const normalized = label.toLowerCase().trim();
  const match = normalized.match(/^([a-z0-9-]+?)(?:-v(\d+))?$/);
  const rawBase = match?.[1] ?? normalized;
  const gen = match?.[2] ? Number(match[2]) : 1;

  const baseProfile =
    CORE_AGENT_PROFILES[rawBase as keyof typeof CORE_AGENT_PROFILES] ??
    CORE_AGENT_PROFILES.momentum;

  if (gen <= 1 && rawBase in CORE_AGENT_PROFILES) {
    return baseProfile;
  }

  return {
    ...baseProfile,
    label: normalized,
    generation: gen,
    displayName: `${baseProfile.displayName} (Gen ${gen})`,
    strategySummary: `${baseProfile.strategySummary} [Mutated Gen ${gen}: tighter drawdown stops & adaptive signal weighting]`,
    defaultSignal: `EVOLVED GEN-${gen} | Adaptive policy initialized; awaiting first debate round (conf: 0.75)`,
    defaultPnl: `+0.00% (0 trades | Gen ${gen} spawn)`,
  };
}
