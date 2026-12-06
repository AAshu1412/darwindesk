/**
 * Deterministic, keyless autonomous Risk Agent watcher for Sepolia EngineBlox timelock holds.
 * Zero LLM calls and zero paid APIs: reads Binance Data API 24h tickers (CoinGecko fallback)
 * and enforces automated risk cancellations or post-timelock approvals on pending vault holds.
 */
import { isAddressEqual } from 'viem';
import {
  approveHoldRequest,
  type BloxchainTxRecordView,
  cancelHoldRequest,
  getTreasuryState,
} from './operations';
import { RISK_APPROVER_ROLE_HASH } from './config';

export type RiskWatchBinanceSymbol = 'ETHUSDT' | 'BTCUSDT' | 'USDCUSDT';

export const RISK_WATCH_THRESHOLDS = {
  crashDropPct: -8,
  volatilitySpikePct: 18,
  usdcDepegPct: 1, // |price - 1.0| > 0.01 (1%)
  maxSimultaneousHolds: 3,
} as const;

export interface LiveTicker24h {
  symbol: RiskWatchBinanceSymbol;
  lastPrice: number;
  priceChangePercent: number;
  highPrice: number;
  lowPrice: number;
  volatilityPct: number;
  source: 'binance' | 'coingecko';
}

export type RiskWatchTickerMap = Partial<Record<RiskWatchBinanceSymbol, LiveTicker24h>>;

export interface HoldMetricSnapshot {
  pendingCount: number;
  eth24hChangePct?: number;
  ethVolatilityPct?: number;
  btc24hChangePct?: number;
  btcVolatilityPct?: number;
  usdcPrice?: number;
  usdcDepegPct?: number;
  releaseInSec: number;
}

export interface RiskEvaluationResult {
  txId: string;
  tokenSymbol: string;
  amount: string;
  requesterEnsName: string;
  action: 'CANCEL' | 'APPROVE' | 'MONITORING';
  triggeredRules: string[];
  reason: string;
  metrics: HoldMetricSnapshot;
}

export interface RiskWatchDecisionLog {
  holdId: string;
  tokenSymbol: string;
  amount: string;
  action: 'CANCELLED' | 'APPROVED' | 'READY_FOR_APPROVAL' | 'MONITORING';
  reason: string;
  triggeredRules: string[];
  metrics: HoldMetricSnapshot;
  txHash?: string;
  explorerUrl?: string;
  error?: string;
}

export interface RiskWatchRunResult {
  checkedAt: string;
  configured: boolean;
  pendingCount: number;
  tickerSource: 'binance' | 'coingecko' | 'mixed' | 'unavailable';
  tickers: RiskWatchTickerMap;
  riskAgentEnsName?: string;
  decisions: RiskWatchDecisionLog[];
}

function computeVolatilityPct(highPrice: number, lowPrice: number): number {
  if (!(lowPrice > 0) || !(highPrice >= lowPrice)) return 0;
  return Number((((highPrice - lowPrice) / lowPrice) * 100).toFixed(2));
}

async function fetchBinance24hTickers(): Promise<RiskWatchTickerMap> {
  const symbolsParam = encodeURIComponent(JSON.stringify(['ETHUSDT', 'BTCUSDT', 'USDCUSDT']));
  const url = `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${symbolsParam}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5_000), cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Binance data-api HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<{
    symbol?: string;
    lastPrice?: string;
    priceChangePercent?: string;
    highPrice?: string;
    lowPrice?: string;
  }>;

  const out: RiskWatchTickerMap = {};
  for (const row of rows) {
    if (row.symbol !== 'ETHUSDT' && row.symbol !== 'BTCUSDT' && row.symbol !== 'USDCUSDT') {
      continue;
    }
    const lastPrice = Number(row.lastPrice);
    const priceChangePercent = Number(row.priceChangePercent);
    const highPrice = Number(row.highPrice);
    const lowPrice = Number(row.lowPrice);
    if (!Number.isFinite(lastPrice) || !Number.isFinite(priceChangePercent)) continue;

    out[row.symbol] = {
      symbol: row.symbol,
      lastPrice,
      priceChangePercent: Number(priceChangePercent.toFixed(2)),
      highPrice: Number.isFinite(highPrice) ? highPrice : lastPrice,
      lowPrice: Number.isFinite(lowPrice) ? lowPrice : lastPrice,
      volatilityPct:
        Number.isFinite(highPrice) && Number.isFinite(lowPrice)
          ? computeVolatilityPct(highPrice, lowPrice)
          : 0,
      source: 'binance',
    };
  }
  return out;
}

async function fetchCoinGecko24hTickers(): Promise<RiskWatchTickerMap> {
  const url =
    'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=ethereum,bitcoin,usd-coin&sparkline=false&price_change_percentage=24h';
  const res = await fetch(url, { signal: AbortSignal.timeout(5_000), cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`CoinGecko markets HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<{
    id?: string;
    current_price?: number;
    price_change_percentage_24h?: number;
    high_24h?: number;
    low_24h?: number;
  }>;

  const idToSymbol: Record<string, RiskWatchBinanceSymbol> = {
    ethereum: 'ETHUSDT',
    bitcoin: 'BTCUSDT',
    'usd-coin': 'USDCUSDT',
  };

  const out: RiskWatchTickerMap = {};
  for (const row of rows) {
    const sym = row.id ? idToSymbol[row.id] : undefined;
    if (!sym || typeof row.current_price !== 'number') continue;
    const lastPrice = row.current_price;
    const changePct = typeof row.price_change_percentage_24h === 'number' ? row.price_change_percentage_24h : 0;
    const highPrice = typeof row.high_24h === 'number' ? row.high_24h : lastPrice;
    const lowPrice = typeof row.low_24h === 'number' ? row.low_24h : lastPrice;

    out[sym] = {
      symbol: sym,
      lastPrice,
      priceChangePercent: Number(changePct.toFixed(2)),
      highPrice,
      lowPrice,
      volatilityPct: computeVolatilityPct(highPrice, lowPrice),
      source: 'coingecko',
    };
  }
  return out;
}

/**
 * Fetches 24h live tickers from Binance's keyless data endpoint (`data-api.binance.vision`)
 * with automatic fallback to CoinGecko if rate-limited or unreachable.
 */
export async function fetchRiskWatchTickers(): Promise<{
  tickers: RiskWatchTickerMap;
  source: 'binance' | 'coingecko' | 'mixed' | 'unavailable';
}> {
  const binance = await fetchBinance24hTickers().catch((): RiskWatchTickerMap => ({}));
  const haveAllFromBinance =
    Boolean(binance.ETHUSDT) && Boolean(binance.BTCUSDT) && Boolean(binance.USDCUSDT);

  if (haveAllFromBinance) {
    return { tickers: binance, source: 'binance' };
  }

  const gecko = await fetchCoinGecko24hTickers().catch((): RiskWatchTickerMap => ({}));
  const merged: RiskWatchTickerMap = { ...gecko, ...binance };
  const sources = new Set(Object.values(merged).map((t) => t.source));

  let source: 'binance' | 'coingecko' | 'mixed' | 'unavailable' = 'unavailable';
  if (sources.size === 2) source = 'mixed';
  else if (sources.has('binance')) source = 'binance';
  else if (sources.has('coingecko')) source = 'coingecko';

  return { tickers: merged, source };
}

function findNewestTxId(holds: readonly BloxchainTxRecordView[]): bigint | null {
  let maxId: bigint | null = null;
  for (const h of holds) {
    try {
      const id = BigInt(h.txId);
      if (maxId === null || id > maxId) maxId = id;
    } catch {
      // Skip non-numeric IDs safely.
    }
  }
  return maxId;
}

/**
 * Evaluates all 3 deterministic Risk Agent rules for a pending EngineBlox hold.
 * Pure function exported for unit testing.
 */
export function evaluatePendingHoldRules(params: {
  hold: BloxchainTxRecordView;
  pendingHolds: readonly BloxchainTxRecordView[];
  tickers: RiskWatchTickerMap;
  nowSec?: number;
}): RiskEvaluationResult {
  const { hold, pendingHolds, tickers } = params;
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const tokenSymbol = hold.decodedTransfer?.tokenSymbol ?? 'UNKNOWN';
  const amount = hold.decodedTransfer?.amount ?? '—';

  const eth = tickers.ETHUSDT;
  const btc = tickers.BTCUSDT;
  const usdc = tickers.USDCUSDT;
  const usdcDepegPct =
    usdc !== undefined ? Number((Math.abs(usdc.lastPrice - 1.0) * 100).toFixed(3)) : undefined;

  const releaseSec = Number(hold.releaseTime) || 0;
  const releaseInSec = Math.max(0, releaseSec - nowSec);

  const metrics: HoldMetricSnapshot = {
    pendingCount: pendingHolds.length,
    eth24hChangePct: eth?.priceChangePercent,
    ethVolatilityPct: eth?.volatilityPct,
    btc24hChangePct: btc?.priceChangePercent,
    btcVolatilityPct: btc?.volatilityPct,
    usdcPrice: usdc?.lastPrice,
    usdcDepegPct,
    releaseInSec,
  };

  const triggeredRules: string[] = [];
  const reasons: string[] = [];

  // Rule 3: Hold velocity anomaly (>= 3 pending holds queued simultaneously -> cancel newest)
  if (pendingHolds.length >= RISK_WATCH_THRESHOLDS.maxSimultaneousHolds) {
    const newestId = findNewestTxId(pendingHolds);
    try {
      if (newestId !== null && BigInt(hold.txId) === newestId) {
        triggeredRules.push('HOLD_VELOCITY_ANOMALY');
        reasons.push(
          `${pendingHolds.length} simultaneous holds queued (>= ${RISK_WATCH_THRESHOLDS.maxSimultaneousHolds}); cancelling newest hold #${hold.txId}`,
        );
      }
    } catch {
      // Ignore unparseable txId.
    }
  }

  // Rules 1 & 2 depend on the underlying vault token
  if (tokenSymbol === 'MockWETH') {
    if (eth) {
      if (eth.priceChangePercent < RISK_WATCH_THRESHOLDS.crashDropPct) {
        triggeredRules.push('ETH_24H_CRASH');
        reasons.push(`ETHUSDT 24h change ${eth.priceChangePercent}% < ${RISK_WATCH_THRESHOLDS.crashDropPct}%`);
      }
      if (eth.volatilityPct > RISK_WATCH_THRESHOLDS.volatilitySpikePct) {
        triggeredRules.push('ETH_INTRADAY_VOLATILITY');
        reasons.push(`ETHUSDT intraday volatility ${eth.volatilityPct}% > ${RISK_WATCH_THRESHOLDS.volatilitySpikePct}%`);
      }
    }
  } else if (tokenSymbol === 'MockWBTC') {
    if (btc) {
      if (btc.priceChangePercent < RISK_WATCH_THRESHOLDS.crashDropPct) {
        triggeredRules.push('BTC_24H_CRASH');
        reasons.push(`BTCUSDT 24h change ${btc.priceChangePercent}% < ${RISK_WATCH_THRESHOLDS.crashDropPct}%`);
      }
      if (btc.volatilityPct > RISK_WATCH_THRESHOLDS.volatilitySpikePct) {
        triggeredRules.push('BTC_INTRADAY_VOLATILITY');
        reasons.push(`BTCUSDT intraday volatility ${btc.volatilityPct}% > ${RISK_WATCH_THRESHOLDS.volatilitySpikePct}%`);
      }
    }
  } else {
    // MockUSDC (or unknown token): check USDC > 1% depeg OR broader ETH/BTC market crash/volatility
    if (usdc && Math.abs(usdc.lastPrice - 1.0) > RISK_WATCH_THRESHOLDS.usdcDepegPct / 100) {
      triggeredRules.push('USDC_DEPEG');
      reasons.push(`USDCUSDT $${usdc.lastPrice.toFixed(4)} depegged ${usdcDepegPct}% (> 1%)`);
    }
    if (eth && eth.priceChangePercent < RISK_WATCH_THRESHOLDS.crashDropPct) {
      triggeredRules.push('ETH_24H_CRASH');
      reasons.push(`Broader ETHUSDT 24h change ${eth.priceChangePercent}% < ${RISK_WATCH_THRESHOLDS.crashDropPct}%`);
    }
    if (eth && eth.volatilityPct > RISK_WATCH_THRESHOLDS.volatilitySpikePct) {
      triggeredRules.push('ETH_INTRADAY_VOLATILITY');
      reasons.push(`Broader ETHUSDT volatility ${eth.volatilityPct}% > ${RISK_WATCH_THRESHOLDS.volatilitySpikePct}%`);
    }
    if (btc && btc.priceChangePercent < RISK_WATCH_THRESHOLDS.crashDropPct) {
      triggeredRules.push('BTC_24H_CRASH');
      reasons.push(`Broader BTCUSDT 24h change ${btc.priceChangePercent}% < ${RISK_WATCH_THRESHOLDS.crashDropPct}%`);
    }
    if (btc && btc.volatilityPct > RISK_WATCH_THRESHOLDS.volatilitySpikePct) {
      triggeredRules.push('BTC_INTRADAY_VOLATILITY');
      reasons.push(`Broader BTCUSDT volatility ${btc.volatilityPct}% > ${RISK_WATCH_THRESHOLDS.volatilitySpikePct}%`);
    }
  }

  if (triggeredRules.length > 0) {
    return {
      txId: hold.txId,
      tokenSymbol,
      amount,
      requesterEnsName: hold.requesterEnsName,
      action: 'CANCEL',
      triggeredRules,
      reason: reasons.join(' · '),
      metrics,
    };
  }

  if (releaseSec > 0 && nowSec >= releaseSec) {
    return {
      txId: hold.txId,
      tokenSymbol,
      amount,
      requesterEnsName: hold.requesterEnsName,
      action: 'APPROVE',
      triggeredRules: [],
      reason: 'Timelock matured and all live market & velocity checks passed.',
      metrics,
    };
  }

  const metricParts: string[] = [];
  if (tokenSymbol === 'MockWETH' && eth) {
    metricParts.push(`ETH $${eth.lastPrice.toLocaleString('en-US')} (${eth.priceChangePercent}% 24h, vol ${eth.volatilityPct}%)`);
  } else if (tokenSymbol === 'MockWBTC' && btc) {
    metricParts.push(`BTC $${btc.lastPrice.toLocaleString('en-US')} (${btc.priceChangePercent}% 24h, vol ${btc.volatilityPct}%)`);
  } else {
    if (usdc) metricParts.push(`USDC $${usdc.lastPrice.toFixed(4)} (${usdcDepegPct}% depeg)`);
    if (eth) metricParts.push(`ETH ${eth.priceChangePercent}% / vol ${eth.volatilityPct}%`);
    if (btc) metricParts.push(`BTC ${btc.priceChangePercent}% / vol ${btc.volatilityPct}%`);
  }
  metricParts.push(`holds ${pendingHolds.length}/${RISK_WATCH_THRESHOLDS.maxSimultaneousHolds}`);

  return {
    txId: hold.txId,
    tokenSymbol,
    amount,
    requesterEnsName: hold.requesterEnsName,
    action: 'MONITORING',
    triggeredRules: [],
    reason: `Healthy · ${metricParts.join(' · ')}`,
    metrics,
  };
}

/**
 * Inspects all pending EngineBlox timelock holds on Sepolia against live Binance/CoinGecko 24h data,
 * signing on-chain cancellations or post-timelock approvals with the Risk agent wallet when triggered.
 */
export async function runAutonomousRiskWatcher(): Promise<RiskWatchRunResult> {
  const checkedAt = new Date().toISOString();
  const [treasury, tickerResult] = await Promise.all([
    getTreasuryState(),
    fetchRiskWatchTickers(),
  ]);

  if (!treasury.configured || !treasury.accountAddress) {
    return {
      checkedAt,
      configured: false,
      pendingCount: 0,
      tickerSource: tickerResult.source,
      tickers: tickerResult.tickers,
      decisions: [],
    };
  }

  const pendingHolds = treasury.pendingTransactions.filter((h) => h.statusName === 'PENDING');
  const riskRoleRow = treasury.roles.find(
    (r) => r.roleHash.toLowerCase() === RISK_APPROVER_ROLE_HASH.toLowerCase(),
  );
  const riskIsMember = Boolean(
    riskRoleRow?.members.some((m) => isAddressEqual(m.address, treasury.actors.risk.address)),
  );
  const riskCanApprove =
    riskIsMember &&
    Boolean(
      riskRoleRow?.permissions.some((p) => p.actions.includes('EXECUTE_TIME_DELAY_APPROVE')),
    );

  const nowSec = Math.floor(Date.now() / 1000);
  const decisions: RiskWatchDecisionLog[] = [];

  // Run evaluations & Sepolia writes sequentially so risk.darwindesk.eth never collides on nonces.
  for (const hold of pendingHolds) {
    const evalRes = evaluatePendingHoldRules({
      hold,
      pendingHolds,
      tickers: tickerResult.tickers,
      nowSec,
    });

    if (evalRes.action === 'CANCEL') {
      try {
        const res = await cancelHoldRequest({
          txId: hold.txId,
          accountAddress: treasury.accountAddress,
        });
        decisions.push({
          holdId: hold.txId,
          tokenSymbol: evalRes.tokenSymbol,
          amount: evalRes.amount,
          action: 'CANCELLED',
          reason: evalRes.reason,
          triggeredRules: evalRes.triggeredRules,
          metrics: evalRes.metrics,
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
        });
      } catch (err) {
        decisions.push({
          holdId: hold.txId,
          tokenSymbol: evalRes.tokenSymbol,
          amount: evalRes.amount,
          action: 'MONITORING',
          reason: evalRes.reason,
          triggeredRules: evalRes.triggeredRules,
          metrics: evalRes.metrics,
          error: err instanceof Error ? err.message : 'Risk auto-cancel failed',
        });
      }
    } else if (evalRes.action === 'APPROVE') {
      if (!riskCanApprove) {
        decisions.push({
          holdId: hold.txId,
          tokenSymbol: evalRes.tokenSymbol,
          amount: evalRes.amount,
          action: 'READY_FOR_APPROVAL',
          reason: `${evalRes.reason} (approver role missing EXECUTE_TIME_DELAY_APPROVE on vault)`,
          triggeredRules: [],
          metrics: evalRes.metrics,
        });
        continue;
      }

      try {
        const res = await approveHoldRequest({
          txId: hold.txId,
          accountAddress: treasury.accountAddress,
        });
        decisions.push({
          holdId: hold.txId,
          tokenSymbol: evalRes.tokenSymbol,
          amount: evalRes.amount,
          action: 'APPROVED',
          reason: evalRes.reason,
          triggeredRules: [],
          metrics: evalRes.metrics,
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        decisions.push({
          holdId: hold.txId,
          tokenSymbol: evalRes.tokenSymbol,
          amount: evalRes.amount,
          action: msg.includes('NoPermission') ? 'READY_FOR_APPROVAL' : 'MONITORING',
          reason: evalRes.reason,
          triggeredRules: [],
          metrics: evalRes.metrics,
          error: msg,
        });
      }
    } else {
      decisions.push({
        holdId: hold.txId,
        tokenSymbol: evalRes.tokenSymbol,
        amount: evalRes.amount,
        action: 'MONITORING',
        reason: evalRes.reason,
        triggeredRules: [],
        metrics: evalRes.metrics,
      });
    }
  }

  return {
    checkedAt,
    configured: true,
    pendingCount: pendingHolds.length,
    tickerSource: tickerResult.source,
    tickers: tickerResult.tickers,
    riskAgentEnsName: treasury.actors.risk.ensName,
    decisions,
  };
}
