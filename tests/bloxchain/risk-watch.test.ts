import { describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import type { BloxchainTxRecordView } from '../../src/lib/bloxchain/operations';
import {
  evaluatePendingHoldRules,
  type RiskWatchTickerMap,
} from '../../src/lib/bloxchain/risk-watch';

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

  it('triggers CANCEL on MockWETH when ETH drops < -8% or intraday volatility exceeds 12%', () => {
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

    const volTickers: RiskWatchTickerMap = {
      ...CALM_TICKERS,
      ETHUSDT: {
        ...CALM_TICKERS.ETHUSDT!,
        volatilityPct: 14.5,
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
        volatilityPct: 13.1,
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
