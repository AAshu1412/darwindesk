import { describe, expect, it } from 'vitest';
import { computeDeskConsensus } from '../../src/lib/agents/debate';
import type { AgentDebateVote } from '../../src/lib/agents/llm';
import {
  hbarToTinybars,
  HEDERA_TESTNET_CAIP2,
  SAUCERSWAP_TESTNET,
  tinybarsToWeibars,
} from '../../src/lib/hedera/config';
import { compactHcsPayload, HCS_SAFE_SINGLE_CHUNK_BYTES } from '../../src/lib/hedera/hcs';
import { parseRssHeadlines } from '../../src/lib/hedera/market-data';
import {
  buildIntelPaymentRequired,
  decodeServerPaymentRequired,
  INTEL_PRICE_TINYBARS,
} from '../../src/lib/hedera/x402';

function makeVote(overrides: Partial<AgentDebateVote>): AgentDebateVote {
  return {
    agent: 'macro',
    ensName: 'macro.darwindesk.eth',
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
      backedAgent: 'momentum',
      priceUsd: 0.089123456,
      change24hPct: 4.5678,
      x402Tx: '0.0.7162784@1733299999.123456789',
      verdict: 'EXECUTE_NORMAL',
      swapTx: `0x${'a'.repeat(64)}`,
      bloxTx: `0x${'b'.repeat(64)}`,
      ensTx: `0x${'c'.repeat(64)}`,
      votes: [
        { a: 'macro', id8004: '12345678901234', s: 'BUY', c: 86, hbar: 0.125 },
        { a: 'momentum', id8004: '2', s: 'BUY', c: 91, hbar: 0.15 },
        { a: 'contrarian', id8004: '3', s: 'HOLD', c: 58, hbar: 0.05 },
        { a: 'risk', id8004: '4', s: 'HOLD', c: 72, hbar: 0.1 },
      ],
    });

    expect(Buffer.byteLength(payload, 'utf8')).toBeLessThanOrEqual(HCS_SAFE_SINGLE_CHUNK_BYTES);
    const parsed = JSON.parse(payload) as { v: number; d: string; vts: unknown[] };
    expect(parsed.v).toBe(1);
    expect(parsed.d).toBe('EXECUTE_NORMAL');
    expect(parsed.vts.length).toBe(4);
  });

  it('computes consensus verdicts across normal, oversized-hold, rogue-block, and SELL inventory checks', () => {
    const bullishVotes = [
      makeVote({ agent: 'macro', stance: 'BUY', confidence: 84, proposedAmountHbar: 0.1 }),
      makeVote({ agent: 'momentum', stance: 'BUY', confidence: 90, proposedAmountHbar: 0.12 }),
      makeVote({ agent: 'contrarian', stance: 'HOLD', confidence: 55, proposedAmountHbar: 0.08 }),
      makeVote({ agent: 'risk', stance: 'HOLD', confidence: 70, proposedAmountHbar: 0.1 }),
    ];

    const normalBuy = computeDeskConsensus({
      votes: bullishVotes,
      mode: 'normal',
      sauceBalanceNumeric: 0,
    });
    expect(normalBuy.verdict).toBe('EXECUTE_NORMAL');
    expect(normalBuy.direction).toBe('BUY');
    expect(normalBuy.leadAgent).toBe('momentum');
    expect(normalBuy.approvedAmountUsdc).toBe('5');

    const holdOversized = computeDeskConsensus({
      votes: bullishVotes,
      mode: 'oversized-hold',
    });
    expect(holdOversized.verdict).toBe('HOLD_OVERSIZED');
    expect(holdOversized.riskVote).toBe('HOLD_FOR_REVIEW');
    expect(holdOversized.approvedAmountUsdc).toBe('50');

    const rogueBlocked = computeDeskConsensus({
      votes: bullishVotes,
      mode: 'rogue-block',
    });
    expect(rogueBlocked.verdict).toBe('BLOCK_ROGUE');
    expect(rogueBlocked.riskVote).toBe('VETO');

    const bearishVotes = [
      makeVote({ agent: 'macro', stance: 'SELL', confidence: 88, proposedAmountHbar: 0.1 }),
      makeVote({ agent: 'momentum', stance: 'SELL', confidence: 82, proposedAmountHbar: 0.1 }),
      makeVote({ agent: 'contrarian', stance: 'BUY', confidence: 50, proposedAmountHbar: 0.05 }),
      makeVote({ agent: 'risk', stance: 'HOLD', confidence: 65, proposedAmountHbar: 0.1 }),
    ];

    // Without SAUCE inventory, falls back cleanly to BUY entry rather than failing swap
    const noSauceFallback = computeDeskConsensus({
      votes: bearishVotes,
      mode: 'normal',
      sauceBalanceNumeric: 0,
    });
    expect(noSauceFallback.direction).toBe('BUY');

    // With SAUCE inventory >= 1, executes SELL (SAUCE -> HBAR)
    const withSauceSell = computeDeskConsensus({
      votes: bearishVotes,
      mode: 'normal',
      sauceBalanceNumeric: 5.5,
    });
    expect(withSauceSell.direction).toBe('SELL');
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
});
