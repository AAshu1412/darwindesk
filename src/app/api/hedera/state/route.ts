import { NextResponse } from 'next/server';
import { resolveDeskHederaAccounts } from '@/lib/hedera/accounts';
import {
  getHederaRuntimeConfig,
  hashscanTopicUrl,
  HEDERA_TESTNET_CAIP2,
  HEDERA_TESTNET_CHAIN_ID,
  SAUCERSWAP_TESTNET,
} from '@/lib/hedera/config';
import { getSaucePoolQuote } from '@/lib/hedera/defi';
import { fetchRecentHcsDecisions } from '@/lib/hedera/hcs';
import { fetchLiveMarketIntelligence } from '@/lib/hedera/market-data';
import { getBlockySupportedHedera } from '@/lib/hedera/x402';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const cfg = getHederaRuntimeConfig();
    const [accounts, poolQuote, blockySupported, recentHcsDecisions, intelligence] =
      await Promise.all([
        resolveDeskHederaAccounts().catch(() => []),
        getSaucePoolQuote('0.1').catch(() => null),
        getBlockySupportedHedera().catch(() => null),
        fetchRecentHcsDecisions(cfg.hcsTopicId, 8).catch(() => []),
        fetchLiveMarketIntelligence('HBAR').catch(() => null),
      ]);

    const anyFundedAccount = accounts.some(
      (acct) => acct.exists && Number(acct.hbarBalance || '0') > 0,
    );

    return NextResponse.json({
      network: HEDERA_TESTNET_CAIP2,
      chainId: HEDERA_TESTNET_CHAIN_ID,
      hcsTopicId: cfg.hcsTopicId ?? null,
      hcsTopicUrl: cfg.hcsTopicId ? hashscanTopicUrl(cfg.hcsTopicId) : null,
      routerId: SAUCERSWAP_TESTNET.v1RouterId,
      sauceTokenId: SAUCERSWAP_TESTNET.sauceTokenId,
      bootstrapped: anyFundedAccount && Boolean(cfg.hcsTopicId),
      hasFundedAccounts: anyFundedAccount,
      operatorConfigured: Boolean(cfg.operatorId && cfg.operatorKey),
      blockyFeePayer: blockySupported?.feePayer ?? null,
      accounts,
      poolQuote,
      intelligence,
      recentHcsDecisions,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load Hedera testnet state';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
