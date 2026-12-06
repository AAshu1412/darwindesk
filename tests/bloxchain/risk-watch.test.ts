import { describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import type { BloxchainTxRecordView } from '../../src/lib/bloxchain/operations';
import { reduceRiskWatchUpdate } from '../../src/lib/bloxchain/risk-toast-state';
import {
  evaluatePendingHoldRules,
  type RiskWatchRunResult,
  type RiskWatchTickerMap,
} from '../../src/lib/bloxchain/risk-watch';
import {
  formatHoldCountdownLabel,
  formatTimelockFraming,
} from '../../src/lib/format';

const USER = '0x6666666666666666666666666666666666666666' as Address;
const TARGET = '0x240b0316df57887dbbe58b586508b19e633a14aa' as Address;
const SEL = '0xa9059cbb' as Hex;

function makeHold(
  txId: string,
  tokenSymbol: 'MockUSDC' | 'MockWETH' | 'MockWBTC',
  amount: string,
  releaseTimeSec = 2_000_000_000,
): BloxchainTxRecordView {
  return {
    txId,
    statusCode: 1,
    statusName: 'PENDING',
    releaseTime: String(releaseTimeSec),
    releaseAtIso: new Date(releaseTimeSec * 1000).toISOString(),
    requester: USER,
    requesterEnsName: 'USER_WALLET',
    target: TARGET,
    executionSelector: SEL,
    decodedTransfer: {
      recipient: USER,
      tokenSymbol,
      decimals: tokenSymbol === 'MockUSDC' ? 6 : tokenSymbol === 'MockWBTC' ? 8 : 18,
      amount,
    },
  };
}

const CALM_TICKERS: RiskWatchTickerMap = {
  ETHUSDT: {
    symbol: 'ETHUSDT',
    lastPrice: 3200,
    priceChangePercent: 1.8,
    highPrice: 3260,
    lowPrice: 3140,
    volatilityPct: 3.82,
    source: 'binance',
  },
  BTCUSDT: {
    symbol: 'BTCUSDT',
    lastPrice: 95000,
    priceChangePercent: -1.2,
    highPrice: 96500,
    lowPrice: 93800,
    volatilityPct: 2.88,
    source: 'binance',
  },
  USDCUSDT: {
    symbol: 'USDCUSDT',
    lastPrice: 1.0002,
    priceChangePercent: 0.01,
    highPrice: 1.0005,
    lowPrice: 0.9998,
    volatilityPct: 0.07,
    source: 'binance',
  },
};

describe('Autonomous Risk Agent deterministic watcher rules', () => {
  it('returns MONITORING when MockWETH/MockWBTC/MockUSDC holds are within healthy thresholds', () => {
    const hEth = makeHold('10', 'MockWETH', '1', 2_000_000_000);
    const hUsdc = makeHold('11', 'MockUSDC', '50', 2_000_000_000);
    const nowSec = 1_999_990_000;

    const r1 = evaluatePendingHoldRules({
      hold: hEth,
      pendingHolds: [hEth, hUsdc],
      tickers: CALM_TICKERS,
      nowSec,
    });
    expect(r1.action).toBe('MONITORING');
    expect(r1.triggeredRules).toEqual([]);

    const r2 = evaluatePendingHoldRules({
      hold: hUsdc,
      pendingHolds: [hEth, hUsdc],
      tickers: CALM_TICKERS,
      nowSec,
    });
    expect(r2.action).toBe('MONITORING');
    expect(r2.triggeredRules).toEqual([]);
  });

  it('triggers CANCEL on MockWETH when ETH drops < -8% or intraday volatility exceeds 18%', () => {
    const hEth = makeHold('21', 'MockWETH', '1', 2_000_000_000);
    const crashTickers: RiskWatchTickerMap = {
      ...CALM_TICKERS,
      ETHUSDT: {
        ...CALM_TICKERS.ETHUSDT!,
        priceChangePercent: -9.4,
      },
    };
    const crashRes = evaluatePendingHoldRules({
      hold: hEth,
      pendingHolds: [hEth],
      tickers: crashTickers,
      nowSec: 1_999_990_000,
    });
    expect(crashRes.action).toBe('CANCEL');
    expect(crashRes.triggeredRules).toContain('ETH_24H_CRASH');

    const moderateVolTickers: RiskWatchTickerMap = {
      ...CALM_TICKERS,
      ETHUSDT: {
        ...CALM_TICKERS.ETHUSDT!,
        volatilityPct: 14.5,
      },
    };
    const moderateRes = evaluatePendingHoldRules({
      hold: hEth,
      pendingHolds: [hEth],
      tickers: moderateVolTickers,
      nowSec: 1_999_990_000,
    });
    expect(moderateRes.action).toBe('MONITORING');
    expect(moderateRes.triggeredRules).toEqual([]);

    const volTickers: RiskWatchTickerMap = {
      ...CALM_TICKERS,
      ETHUSDT: {
        ...CALM_TICKERS.ETHUSDT!,
        volatilityPct: 19.2,
      },
    };
    const volRes = evaluatePendingHoldRules({
      hold: hEth,
      pendingHolds: [hEth],
      tickers: volTickers,
      nowSec: 1_999_990_000,
    });
    expect(volRes.action).toBe('CANCEL');
    expect(volRes.triggeredRules).toContain('ETH_INTRADAY_VOLATILITY');
  });

  it('triggers CANCEL on MockUSDC on >1% USDC depeg OR broader ETH/BTC crash/volatility', () => {
    const hUsdc = makeHold('30', 'MockUSDC', '50', 2_000_000_000);
    const depegTickers: RiskWatchTickerMap = {
      ...CALM_TICKERS,
      USDCUSDT: {
        ...CALM_TICKERS.USDCUSDT!,
        lastPrice: 0.985,
      },
    };
    const depegRes = evaluatePendingHoldRules({
      hold: hUsdc,
      pendingHolds: [hUsdc],
      tickers: depegTickers,
      nowSec: 1_999_990_000,
    });
    expect(depegRes.action).toBe('CANCEL');
    expect(depegRes.triggeredRules).toContain('USDC_DEPEG');

    const btcSpikeTickers: RiskWatchTickerMap = {
      ...CALM_TICKERS,
      BTCUSDT: {
        ...CALM_TICKERS.BTCUSDT!,
        volatilityPct: 18.6,
      },
    };
    const btcRes = evaluatePendingHoldRules({
      hold: hUsdc,
      pendingHolds: [hUsdc],
      tickers: btcSpikeTickers,
      nowSec: 1_999_990_000,
    });
    expect(btcRes.action).toBe('CANCEL');
    expect(btcRes.triggeredRules).toContain('BTC_INTRADAY_VOLATILITY');
  });

  it('cancels ONLY the newest hold when 3+ pending holds queue simultaneously', () => {
    const h1 = makeHold('41', 'MockUSDC', '50', 2_000_000_000);
    const h2 = makeHold('42', 'MockWETH', '1', 2_000_000_000);
    const h3 = makeHold('43', 'MockWBTC', '0.1', 2_000_000_000);
    const queue = [h1, h2, h3];

    const resOld = evaluatePendingHoldRules({
      hold: h1,
      pendingHolds: queue,
      tickers: CALM_TICKERS,
      nowSec: 1_999_990_000,
    });
    const resMid = evaluatePendingHoldRules({
      hold: h2,
      pendingHolds: queue,
      tickers: CALM_TICKERS,
      nowSec: 1_999_990_000,
    });
    const resNewest = evaluatePendingHoldRules({
      hold: h3,
      pendingHolds: queue,
      tickers: CALM_TICKERS,
      nowSec: 1_999_990_000,
    });

    expect(resOld.action).toBe('MONITORING');
    expect(resMid.action).toBe('MONITORING');
    expect(resNewest.action).toBe('CANCEL');
    expect(resNewest.triggeredRules).toEqual(['HOLD_VELOCITY_ANOMALY']);
  });

  it('triggers APPROVE after releaseTime passes if all risk checks pass', () => {
    const matured = makeHold('55', 'MockWBTC', '0.1', 2_000_000_000);
    const res = evaluatePendingHoldRules({
      hold: matured,
      pendingHolds: [matured],
      tickers: CALM_TICKERS,
      nowSec: 2_000_000_001,
    });
    expect(res.action).toBe('APPROVE');
    expect(res.triggeredRules).toEqual([]);
  });
});

describe('Timelock countdown & RiskToast state helpers', () => {
  it('formats dynamic timelock framing cleanly for 90s demo vs 24h production', () => {
    const short = formatTimelockFraming('90');
    expect(short.isShortDemo).toBe(true);
    expect(short.durationLabel).toBe('90s');
    expect(short.badgeText).toBe('On-Chain Timelock: 90s Demo Mode (24h in Production)');

    const prod = formatTimelockFraming('86400');
    expect(prod.isShortDemo).toBe(false);
    expect(prod.durationLabel).toBe('24h');
    expect(prod.badgeText).toBe('On-Chain Timelock: 24h (Enforced by BasicAccount.sol)');

    const now = 1_000_000_000;
    expect(formatHoldCountdownLabel(now + 84_000, now)).toBe('01m 24s remaining');
    expect(formatHoldCountdownLabel(now + (23 * 3600 + 59 * 60 + 12) * 1000, now)).toBe(
      '23h 59m 12s remaining',
    );
    expect(formatHoldCountdownLabel(now - 1, now)).toBe(
      'Timer expired — Risk Agent settling on-chain...',
    );
  });

  it('emits deduplicated RiskToast events only on APPROVED / CANCELLED settlements', () => {
    const baseResult: RiskWatchRunResult = {
      checkedAt: '2026-12-06T07:00:00.000Z',
      configured: true,
      pendingCount: 2,
      tickerSource: 'binance',
      tickers: CALM_TICKERS,
      decisions: [
        {
          holdId: '7',
          tokenSymbol: 'MockWETH',
          amount: '1',
          action: 'CANCELLED',
          reason: 'ETHUSDT 24h change -9.4% < -8%',
          triggeredRules: ['ETH_24H_CRASH'],
          metrics: { pendingCount: 2, releaseInSec: 86000 },
          txHash: '0xabc',
          explorerUrl: 'https://sepolia.etherscan.io/tx/0xabc',
        },
        {
          holdId: '8',
          tokenSymbol: 'MockUSDC',
          amount: '50',
          action: 'MONITORING',
          reason: 'Healthy',
          triggeredRules: [],
          metrics: { pendingCount: 2, releaseInSec: 86000 },
        },
      ],
    };

    const first = reduceRiskWatchUpdate({
      result: baseResult,
      prevLog: [],
      prevSettledIds: {},
      seenToastKeys: {},
      nowMs: 1_700_000_000_000,
    });
    expect(first.hasSettlement).toBe(true);
    expect(first.newToasts).toHaveLength(1);
    expect(first.newToasts[0]).toMatchObject({
      action: 'CANCELLED',
      holdId: '7',
      tokenSymbol: 'MockWETH',
      amount: '1',
      explorerUrl: 'https://sepolia.etherscan.io/tx/0xabc',
    });
    expect(first.nextSettledIds['7']).toBe(true);
    expect(first.nextSettledIds['8']).toBeUndefined();

    // Duplicate poll with same txHash must NOT emit another toast
    const second = reduceRiskWatchUpdate({
      result: baseResult,
      prevLog: first.nextLog,
      prevSettledIds: first.nextSettledIds,
      seenToastKeys: first.nextSeenToastKeys,
      nowMs: 1_700_000_015_000,
    });
    expect(second.newToasts).toHaveLength(0);
    expect(second.hasSettlement).toBe(false);
  });
});
