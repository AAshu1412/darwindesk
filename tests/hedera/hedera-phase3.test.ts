import { describe, expect, it } from 'vitest';
import { computeDeskConsensus, formatRegimeSignal } from '../../src/lib/agents/debate';
import type { AgentDebateVote } from '../../src/lib/agents/llm';
import {
  hbarToTinybars,
  HEDERA_TESTNET_CAIP2,
  SAUCERSWAP_TESTNET,
  tinybarsToWeibars,
} from '../../src/lib/hedera/config';
import {
  computeBufferedGasLimit,
  computeHtsApprovalAmount,
  DEFAULT_SAUCERSWAP_GAS_LIMIT,
  HEDERA_INT64_MAX,
} from '../../src/lib/hedera/defi';
import { compactHcsPayload, HCS_SAFE_SINGLE_CHUNK_BYTES } from '../../src/lib/hedera/hcs';
import { parseHcsReplayMessage } from '../../src/lib/hedera/hcs-replay';
import { parseRssHeadlines } from '../../src/lib/hedera/market-data';
import {
  buildIntelPaymentRequired,
  decodeServerPaymentRequired,
  INTEL_PRICE_TINYBARS,
} from '../../src/lib/hedera/x402';

function makeVote(overrides: Partial<AgentDebateVote>): AgentDebateVote {
  return {
    agent: 'regime',
    label: 'regime',
    ensName: 'regime.darwindesk.eth',
    erc8004Id: '1',
    ensip25Verified: true,
    stance: 'BUY',
    confidence: 80,
    proposedAmountHbar: 0.1,
    targetAsset: 'HBAR',
    thesis: 'Liquidity expanding across major pairs.',
    keyCatalyst: 'Spot inflow uptick',
    provider: 'quant-fallback',
    ...overrides,
  };
}

describe('Phase 3 Hedera + x402 + Multi-Agent Consensus', () => {
  it('encodes and decodes x402 PAYMENT-REQUIRED headers for hedera:testnet', () => {
    const built = buildIntelPaymentRequired({
      resourceUrl: 'https://darwindesk.vercel.app/api/intel/signal?asset=HBAR',
      payTo: '0.0.123456',
      feePayer: '0.0.7162784',
      amountTinybars: INTEL_PRICE_TINYBARS,
    });

    expect(built.requirements.network).toBe(HEDERA_TESTNET_CAIP2);
    expect(built.requirements.asset).toBe('0.0.0');
    expect(built.requirements.amount).toBe(INTEL_PRICE_TINYBARS);
    expect(built.requirements.extra?.feePayer).toBe('0.0.7162784');

    const decoded = decodeServerPaymentRequired(built.headerBase64);
    expect(decoded.x402Version).toBe(2);
    expect(decoded.accepts).toHaveLength(1);
    expect(decoded.accepts[0]?.payTo).toBe('0.0.123456');
    expect(decoded.accepts[0]?.extra?.feePayer).toBe('0.0.7162784');
  });

  it('converts HBAR -> tinybars (10^8) -> weibars (10^18) accurately for Hedera JSON-RPC', () => {
    const tiny = hbarToTinybars('0.1');
    expect(tiny).toBe(10_000_000n);
    const wei = tinybarsToWeibars(tiny);
    expect(wei).toBe(100_000_000_000_000_000n);
    expect(SAUCERSWAP_TESTNET.v1RouterId).toBe('0.0.19264');
    expect(SAUCERSWAP_TESTNET.sauceTokenId).toBe('0.0.1183558');
  });

  it('compacts verbose HCS decision bundles strictly under 950 UTF-8 bytes', () => {
    const payload = compactHcsPayload({
      roundId: 'dd-long-round-id-exceeding-normal-size-999999',
      asset: 'HBAR',
      mode: 'normal',
      plan: 'HOLD_NO_INVENTORY',
      pruneLabel: 'momentum-v2',
      priceUsd: 0.089123456,
      change24hPct: 4.5678,
      x402Tx: '0.0.7162784@1733299999.123456789',
      verdict: 'EXECUTE_NORMAL',
      swapTx: `0x${'a'.repeat(64)}`,
      bloxTx: `0x${'b'.repeat(64)}`,
      ensTx: `0x${'c'.repeat(64)}`,
      votes: [
        { a: 'regime', id8004: '12345678901234', s: 'BUY', c: 86, hbar: 0.125 },
        { a: 'momentum', id8004: '2', s: 'BUY', c: 91, hbar: 0.15 },
        { a: 'contrarian', id8004: '3', s: 'HOLD', c: 58, hbar: 0.05 },
        { a: 'risk', id8004: '4', s: 'HOLD', c: 72, hbar: 0.1 },
      ],
    });

    expect(Buffer.byteLength(payload, 'utf8')).toBeLessThanOrEqual(HCS_SAFE_SINGLE_CHUNK_BYTES);
    const parsed = JSON.parse(payload) as { v: number; d: string; pl: string; pr: string; vts: unknown[] };
    expect(parsed.v).toBe(1);
    expect(parsed.pl).toBe('HOLD_NO_INVENTORY');
    expect(parsed.pr).toBe('momentum-v2');
    expect(parsed.d).toBe('EXECUTE_NORMAL');
    expect(parsed.vts.length).toBe(4);
  });

  it('computes honest consensus: direction, lead agent and notional (never flips SELL to BUY)', () => {
    const bullishVotes = [
      makeVote({ agent: 'regime', label: 'regime', stance: 'BUY', confidence: 84, proposedAmountHbar: 0.1 }),
      makeVote({ agent: 'momentum', label: 'momentum-v2', stance: 'BUY', confidence: 90, proposedAmountHbar: 0.12 }),
      makeVote({ agent: 'contrarian', label: 'contrarian', stance: 'HOLD', confidence: 55, proposedAmountHbar: 0.08 }),
      makeVote({ agent: 'risk', label: 'risk', stance: 'HOLD', confidence: 70, proposedAmountHbar: 0.1 }),
    ];
    const buy = computeDeskConsensus(bullishVotes);
    expect(buy.direction).toBe('BUY');
    expect(buy.leadAgent).toBe('momentum');
    expect(buy.leadLabel).toBe('momentum-v2');
    expect(buy.notionalHbar).toBe(0.11);

    const bearishVotes = [
      makeVote({ agent: 'regime', stance: 'SELL', confidence: 88 }),
      makeVote({ agent: 'momentum', label: 'momentum', stance: 'SELL', confidence: 82 }),
      makeVote({ agent: 'contrarian', label: 'contrarian', stance: 'BUY', confidence: 50 }),
      makeVote({ agent: 'risk', label: 'risk', stance: 'HOLD', confidence: 65 }),
    ];
    const sell = computeDeskConsensus(bearishVotes);
    expect(sell.direction).toBe('SELL');
    expect(sell.leadAgent).toBe('regime');

    expect(formatRegimeSignal('risk-off', 'ETF | outflows', 7)).toBe('REGIME: risk-off | ETF / outflows | Round 7');
  });

  it('parses CoinDesk/CoinTelegraph RSS XML items safely with CDATA and entities', () => {
    const xml = `
      <rss><channel>
        <item>
          <title><![CDATA[Hedera & SaucerSwap DeFi TVL Jumps 18%]]></title>
          <link>https://www.coindesk.com/markets/hedera-tvl</link>
          <pubDate>Fri, 04 Dec 2026 04:00:00 GMT</pubDate>
        </item>
        <item>
          <title>BTC &amp; ETH Volatility Compresses Ahead of Macro Print</title>
          <link>https://cointelegraph.com/news/btc-eth-vol</link>
        </item>
      </channel></rss>
    `;
    const items = parseRssHeadlines(xml, 'CoinDesk', 3);
    expect(items).toHaveLength(2);
    expect(items[0]?.title).toBe('Hedera & SaucerSwap DeFi TVL Jumps 18%');
    expect(items[0]?.source).toBe('CoinDesk');
    expect(items[1]?.title).toBe('BTC & ETH Volatility Compresses Ahead of Macro Print');
  });

  it('computes safe int64 HTS approval amounts and +25% buffered gas limits (600k fallback)', () => {
    const smallApproval = computeHtsApprovalAmount(30_000n);
    expect(smallApproval).toBe(100_000_000_000n);
    expect(smallApproval).toBeLessThan(HEDERA_INT64_MAX);

    const largeApproval = computeHtsApprovalAmount(50_000_000_000n);
    expect(largeApproval).toBe(500_000_000_000n);
    expect(largeApproval).toBeLessThan(HEDERA_INT64_MAX);

    expect(computeHtsApprovalAmount(HEDERA_INT64_MAX)).toBe(HEDERA_INT64_MAX);
    expect(() => computeHtsApprovalAmount(0n)).toThrow();

    expect(computeBufferedGasLimit(200_000n)).toBe(250_000n);
    expect(computeBufferedGasLimit(null)).toBe(DEFAULT_SAUCERSWAP_GAS_LIMIT);
    expect(DEFAULT_SAUCERSWAP_GAS_LIMIT).toBe(600_000n);
  });

  it('parses full, partial, and raw HCS Mirror Node records safely for read-only debate replay', () => {
    const full = parseHcsReplayMessage({
      sequenceNumber: 12,
      consensusTimestamp: '1796544757.486724471',
      topicId: '0.0.11723825',
      rawBase64: '',
      decodedText: '',
      parsedJson: {
        v: 1,
        r: 'dd-m8abc-1f2e',
        a: 'SAUCE',
        m: 'normal',
        pl: 'EXECUTE',
        p: 0.0185,
        c: 4.2,
        x: '0.0.7162784@1796544736.023549501',
        d: 'normal:BUY',
        vts: [
          { a: 'regime', id: '1', s: 'BUY', c: 82, h: 0.1 },
          { a: 'momentum-v2', id: '5', s: 'BUY', c: 91, h: 0.14 },
          { a: 'contrarian', id: '3', s: 'HOLD', c: 55, h: 0.05 },
          { a: 'risk', id: '4', s: 'BUY', c: 76, h: 0.1 },
        ],
        tx: { s: '0xabc123' },
      },
    });
    expect(full.isCompactPayload).toBe(true);
    expect(full.asset).toBe('SAUCE');
    expect(full.decisionCode).toBe('EXECUTE');
    expect(full.direction).toBe('BUY');
    expect(full.votes).toHaveLength(4);
    expect(full.votes[1]?.agent).toBe('momentum');
    expect(full.avgNotionalHbar).toBe(0.098);
    expect(full.swapTx).toBe('0xabc123');

    const raw = parseHcsReplayMessage({
      sequenceNumber: 2,
      consensusTimestamp: '1796544000.000000000',
      topicId: '0.0.11723825',
      rawBase64: '',
      decodedText: 'legacy-bootstrap-ping',
      parsedJson: null,
    });
    expect(raw.isCompactPayload).toBe(false);
    expect(raw.decisionCode).toBe('RAW_RECORD');
    expect(raw.votes).toEqual([]);
  });
});
