import { describe, expect, it } from 'vitest';
import { decideTrade, planRound } from '../../src/lib/agents/execution-plan';
import { DEFAULT_OWNER_POLICY } from '../../src/lib/config/fleet';

const prices = { HBAR: 0.2, SAUCE: 0.02, USDC: 1 };

describe('planRound', () => {
  it('keeps scenarios separate: swaps never touch the vault, ETH/BTC are analysis-only', () => {
    expect(planRound('normal', 'HBAR')).toMatchObject({ swap: true, vaultHold: false, rejectProof: false });
    expect(planRound('normal', 'ETH')).toMatchObject({ swap: false, analysisOnly: true, vaultHold: false });
    expect(planRound('oversized-hold', 'HBAR')).toMatchObject({ swap: false, vaultHold: true });
    expect(planRound('rogue-block', 'SAUCE')).toMatchObject({ swap: false, vaultHold: false, rejectProof: true });
  });
});

describe('decideTrade', () => {
  const base = { notionalHbar: 0.1, policy: DEFAULT_OWNER_POLICY, pricesUsd: prices };

  it('never fakes SELL -> BUY when USER_WALLET has no inventory', () => {
    const d = decideTrade({ ...base, asset: 'SAUCE', direction: 'SELL', inventory: { SAUCE: 0, HBAR: 50 } });
    expect(d.code).toBe('HOLD_NO_INVENTORY');
    expect(d.reason).toBe('SELL consensus halted: USER_WALLET holds 0 SAUCE');
  });

  it('routes BUY via the quote token with per-token sizing', () => {
    const d = decideTrade({ ...base, asset: 'SAUCE', direction: 'BUY', inventory: { HBAR: 10 } });
    expect(d).toMatchObject({ code: 'EXECUTE', tokenIn: 'HBAR', tokenOut: 'SAUCE', amountIn: '0.100000' });
    const sell = decideTrade({ ...base, asset: 'HBAR', direction: 'SELL', inventory: { HBAR: 10 } });
    expect(sell).toMatchObject({ code: 'EXECUTE', tokenIn: 'HBAR', tokenOut: 'USDC' });
    const buyHbar = decideTrade({ ...base, asset: 'HBAR', direction: 'BUY', inventory: { USDC: 5 } });
    expect(buyHbar).toMatchObject({ tokenIn: 'USDC', tokenOut: 'HBAR', amountIn: '0.020000' });
  });

  it('escalates sizes above the owner cap and refuses analysis-only assets', () => {
    expect(decideTrade({ ...base, notionalHbar: 0.2, asset: 'HBAR', direction: 'BUY', inventory: { USDC: 5 } }).code).toBe(
      'ESCALATED_OVER_CAP',
    );
    expect(decideTrade({ ...base, asset: 'BTC', direction: 'BUY', inventory: {} }).code).toBe('ANALYSIS_ONLY');
  });
});
