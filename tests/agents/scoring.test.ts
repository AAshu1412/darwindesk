import { describe, expect, it } from 'vitest';
import { DEFAULT_OWNER_POLICY } from '../../src/lib/config/fleet';
import {
  formatPnl,
  parseHcsRounds,
  pickPruneCandidate,
  scoreAgentsFromHistory,
} from '../../src/lib/agents/scoring';

const round = (ts: number, p: number, votes: Array<[string, string, number?]>) => ({
  v: 1,
  ts,
  a: 'HBAR',
  p,
  vts: votes.map(([a, s, c]) => ({ a, s, c: c ?? 80 })),
});

describe('HCS PnL scoring', () => {
  it('scores direction vs next price, HOLD = 0, ignores retired macro and malformed rows', () => {
    const rounds = parseHcsRounds([
      round(1, 0.1, [['momentum', 'BUY'], ['contrarian', 'SELL'], ['risk', 'HOLD'], ['macro', 'BUY']]),
      null,
      { ts: 2, a: 'HBAR' } as Record<string, unknown>,
      round(3, 0.11, [['momentum', 'BUY'], ['contrarian', 'SELL']]),
    ]);
    const scores = scoreAgentsFromHistory(rounds, { asset: 'HBAR', priceUsd: 0.1045, ts: 4 });
    expect(scores.macro).toBeUndefined();
    expect(scores.momentum).toMatchObject({ rounds: 2, wins: 1, losses: 1, pnlPct: 5 });
    expect(scores.contrarian).toMatchObject({ wins: 1, losses: 1, consecutiveMisses: 0 });
    expect(scores.risk).toMatchObject({ rounds: 1, wins: 0, losses: 0, pnlPct: 0 });
    expect(formatPnl(scores.momentum)).toBe('+5.00% | 2 rounds | 1W-1L');
    expect(formatPnl(undefined)).toBe('0.00% | 0 rounds | 0W-0L');
  });

  it('prunes on 3 consecutive misses or rolling score <= -2, max one agent, needs 3 scored calls', () => {
    const history = parseHcsRounds([
      round(1, 1.0, [['momentum', 'BUY', 90], ['regime', 'SELL', 50]]),
      round(2, 0.9, [['momentum', 'BUY', 90], ['regime', 'SELL', 50]]),
      round(3, 0.8, [['momentum', 'BUY', 90], ['regime', 'SELL', 50]]),
    ]);
    const scores = scoreAgentsFromHistory(history, { asset: 'HBAR', priceUsd: 0.7, ts: 4 });
    expect(scores.momentum.consecutiveMisses).toBe(3);
    expect(scores.momentum.rollingScore).toBeCloseTo(-2.7);
    const decision = pickPruneCandidate(scores, DEFAULT_OWNER_POLICY, ['momentum', 'regime']);
    expect(decision?.label).toBe('momentum');

    const twoCalls = scoreAgentsFromHistory(history.slice(0, 2), { asset: 'HBAR', priceUsd: 0.8, ts: 3 });
    expect(pickPruneCandidate(twoCalls, DEFAULT_OWNER_POLICY, ['momentum'])).toBeNull();
  });
});
