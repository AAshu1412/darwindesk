import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { privateKeyToAccount } from 'viem/accounts';
import { getUserWalletPrivateKey } from '../../src/lib/config/env';
import {
  createHederaSdkClient,
  ensureHederaAccountKeyPopulated,
  fetchMirrorAccount,
  parseHederaPrivateKey,
  resolveDeskHederaAccounts,
  resolveFundedOperatorClient,
} from '../../src/lib/hedera/accounts';
import { getHederaRuntimeConfig, hashscanTxUrl } from '../../src/lib/hedera/config';
import { executeSaucerSwap } from '../../src/lib/hedera/defi';
import { fetchRecentHcsDecisions, publishDecisionToHcs } from '../../src/lib/hedera/hcs';
import { fetchPaidMarketSignal } from '../../src/lib/hedera/x402';

async function main() {
  const hederaCfg = getHederaRuntimeConfig();
  if (!hederaCfg.hcsTopicId) {
    throw new Error('Missing HEDERA_HCS_TOPIC_ID in .env.local. Run `pnpm hedera:bootstrap` first.');
  }

  console.log('\n============================================================');
  console.log(' DarwinDesk — Phase 3: Live Hedera Testnet Verification');
  console.log('============================================================');
  console.log(`HCS Topic ID: ${hederaCfg.hcsTopicId}\n`);

  const accounts = await resolveDeskHederaAccounts();
  const ownerAcc = accounts.find((a) => a.roleKey === 'owner');
  const userAcc = accounts.find((a) => a.roleKey === 'user');
  const operator = await resolveFundedOperatorClient();

  // USER_WALLET is the desk trader: it pays x402 and swaps.
  const userKey = getUserWalletPrivateKey();
  const userMirror = await fetchMirrorAccount(privateKeyToAccount(userKey).address);
  const useUser = Boolean(userMirror.accountId && Number(userMirror.hbarBalance) >= 0.5);

  const buyerAccountId = useUser && userMirror.accountId ? userMirror.accountId : operator.accountId;
  const buyerRawKey = useUser ? userKey : operator.rawPrivateKey;
  const payToAccountId = ownerAcc?.accountId ?? operator.accountId;

  // Avoid paying from payTo to payTo if same account
  const settledPayTo =
    payToAccountId === buyerAccountId && userAcc?.accountId && userAcc.accountId !== buyerAccountId
      ? userAcc.accountId
      : payToAccountId;

  try {
    // 0. Ensure buyer account is no longer a Hedera hollow account (`key: null` breaks Blocky402 /verify)
    const keyStatus = await ensureHederaAccountKeyPopulated({
      accountId: buyerAccountId,
      rawPrivateKey: buyerRawKey,
    });
    if (!keyStatus.alreadyPopulated) {
      console.log(
        `[0/3] Populated hollow Hedera key for ${buyerAccountId}: tx=${keyStatus.txId} (${keyStatus.keyType ?? 'ECDSA'})\n`,
      );
    }

    // 1. x402 Payment via Blocky402
    console.log(`[1/3] Paying 0.001 HBAR via Blocky402 x402 (buyer=${buyerAccountId} -> payTo=${settledPayTo})...`);
    const intel = await fetchPaidMarketSignal({
      asset: 'HBAR',
      buyerAccountId,
      buyerPrivateKey: buyerRawKey,
      payToAccountId: settledPayTo,
    });
    console.log(`  PASS -> x402 tx: ${intel.settlement.transaction}`);
    console.log(`       HashScan: ${intel.settlement.explorerUrl}`);
    console.log(
      `       Live HBAR: $${intel.intelligence.prices.HBAR.priceUsd} (${intel.intelligence.prices.HBAR.change24hPct}% 24h) | ${intel.intelligence.headlines.length} RSS headlines\n`,
    );

    // 2. SaucerSwap Testnet DeFi Swap
    console.log(`[2/3] Executing live SaucerSwap V1RouterV3 swap (0.1 HBAR -> SAUCE)...`);
    const swap = await executeSaucerSwap({
      privateKey: (buyerRawKey.startsWith('0x') ? buyerRawKey : `0x${buyerRawKey}`) as `0x${string}`,
      tokenIn: 'HBAR',
      tokenOut: 'SAUCE',
      amountIn: '0.1',
    });
    console.log(`  PASS -> Swap tx: ${swap.txHash}`);
    console.log(`       HashScan: ${hashscanTxUrl(swap.txHash)}`);
    console.log(
      `       Swapped ${swap.amountIn} ${swap.tokenInSymbol} -> ~${swap.expectedOut} ${swap.tokenOutSymbol} (SAUCE bal: ${swap.outBalanceAfter})\n`,
    );

    // 2b. Verify HTS-in swap (native AccountAllowanceApproveTransaction + swapExactTokensForETH)
    const sauceReturnNum = Math.max(0.05, Number((Number(swap.expectedOut) * 0.5).toFixed(4)));
    console.log(
      `[2b/3] Executing HTS-in SaucerSwap V1 swap (${sauceReturnNum} SAUCE -> HBAR via native HTS allowance)...`,
    );
    const swapBack = await executeSaucerSwap({
      privateKey: (buyerRawKey.startsWith('0x') ? buyerRawKey : `0x${buyerRawKey}`) as `0x${string}`,
      tokenIn: 'SAUCE',
      tokenOut: 'HBAR',
      amountIn: String(sauceReturnNum),
    });
    console.log(`  PASS -> HTS-in Swap tx: ${swapBack.txHash}`);
    console.log(`       HashScan: ${hashscanTxUrl(swapBack.txHash)}`);
    console.log(
      `       Swapped ${swapBack.amountIn} ${swapBack.tokenInSymbol} -> ~${swapBack.expectedOut} ${swapBack.tokenOutSymbol} (HBAR bal: ${swapBack.outBalanceAfter})\n`,
    );

    // 3. HCS Audit Log Publish
    console.log(`[3/3] Publishing compact verification audit bundle to HCS topic ${hederaCfg.hcsTopicId}...`);
    const hcsClient = createHederaSdkClient(buyerAccountId, parseHederaPrivateKey(buyerRawKey));
    try {
      const hcs = await publishDecisionToHcs({
        client: hcsClient,
        topicId: hederaCfg.hcsTopicId,
        bundle: {
          roundId: `verify-${Date.now().toString(36)}`,
          asset: 'HBAR',
          mode: 'verify',
          priceUsd: intel.intelligence.prices.HBAR.priceUsd,
          change24hPct: intel.intelligence.prices.HBAR.change24hPct,
          x402Tx: intel.settlement.transaction,
          verdict: 'EXECUTE_NORMAL:BUY',
          swapTx: swap.txHash,
          votes: [
            { a: 'regime', s: 'BUY', c: 80, hbar: 0.1 },
            { a: 'risk', s: 'BUY', c: 85, hbar: 0.1 },
          ],
        },
      });
      console.log(`  PASS -> HCS Seq #${hcs.sequenceNumber} (${hcs.payloadBytes} bytes)`);
      console.log(`       Topic HashScan: ${hcs.topicExplorerUrl}`);
      console.log(`       Tx HashScan: ${hcs.txExplorerUrl}`);
    } finally {
      hcsClient.close();
    }

    const recent = await fetchRecentHcsDecisions(hederaCfg.hcsTopicId, 3);
    console.log(`\n[Mirror Node Verification] Found ${recent.length} recent message(s) on topic ${hederaCfg.hcsTopicId}.`);
    console.log('ALL HEDERA SMARTEST DEFI AGENT CHECKS PASSED!\n');
  } finally {
    operator.client.close();
  }
}

main().catch((err) => {
  console.error('\n[hedera:verify FAILED]', err);
  process.exit(1);
});
