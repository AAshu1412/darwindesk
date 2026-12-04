import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { privateKeyToAccount } from 'viem/accounts';
import {
  getAgentPrivateKey,
  getDeskOwnerPrivateKey,
  getPublicEnsConfig,
} from '../../src/lib/config/env';
import {
  ensureHederaAccountKeyPopulated,
  ensureSauceTokenAssociated,
  fetchMirrorAccount,
  resolveDeskHederaAccounts,
  resolveFundedOperatorClient,
  transferHbarToAccountOrAlias,
} from '../../src/lib/hedera/accounts';
import { getHederaRuntimeConfig, hashscanAccountUrl, hashscanTopicUrl } from '../../src/lib/hedera/config';
import { getSaucePoolQuote } from '../../src/lib/hedera/defi';
import { createAuditTopic } from '../../src/lib/hedera/hcs';

async function waitForMirrorAccount(evmAddress: string, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const info = await fetchMirrorAccount(evmAddress);
    if (info.exists && info.accountId) return info;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return fetchMirrorAccount(evmAddress);
}

async function main() {
  const hederaCfg = getHederaRuntimeConfig();
  const ensCfg = getPublicEnsConfig();

  console.log('\n============================================================');
  console.log(' DarwinDesk — Phase 3: Hedera Testnet Bootstrap');
  console.log('============================================================');

  const operator = await resolveFundedOperatorClient();
  const payerBalance = Number(operator.hbarBalance);
  console.log(`Funded Payer: ${operator.accountId} (${payerBalance.toFixed(4)} HBAR)`);

  // Safeguard #1: Adapt funding amounts to 10 HBAR/day faucet cap when DESK_OWNER < 30 HBAR
  const lowBudgetMode = payerBalance < 30;
  const targetByRole: Record<'macro' | 'momentum' | 'contrarian' | 'risk', number> = lowBudgetMode
    ? { macro: 2, momentum: 0.5, contrarian: 0.5, risk: 0.5 }
    : { macro: 5, momentum: 5, contrarian: 5, risk: 5 };

  console.log(
    `Funding profile: ${lowBudgetMode ? 'Faucet-safe (<30 HBAR: 2 HBAR macro, 0.5 HBAR others)' : 'Standard (>=30 HBAR: 5 HBAR per agent)'}\n`,
  );

  try {
    console.log('[1/4] Checking & provisioning Hedera testnet accounts for ENSv2 agents...');
    const initialAccounts = await resolveDeskHederaAccounts();
    for (const acc of initialAccounts) {
      if (acc.roleKey === 'owner') {
        console.log(
          `  - ${acc.ensName} (${acc.evmAddress}): ${acc.accountId ?? 'not created'} | ${acc.hbarBalance} HBAR`,
        );
        continue;
      }

      const target = targetByRole[acc.roleKey];
      const current = Number(acc.hbarBalance);
      if (current < target * 0.5) {
        const delta = Number(Math.max(0.2, target - current).toFixed(2));
        console.log(
          `  -> Auto-creating/funding ${acc.ensName} (${acc.evmAddress}) with ${delta} HBAR...`,
        );
        const txId = await transferHbarToAccountOrAlias({
          client: operator.client,
          fromAccountId: operator.accountId,
          toAccountOrEvmAddress: acc.evmAddress,
          hbarAmount: delta,
        });
        console.log(`     Funded txId=${txId}`);
        await waitForMirrorAccount(acc.evmAddress);
      } else {
        console.log(
          `  - ${acc.ensName} (${acc.accountId}): ${acc.hbarBalance} HBAR (OK)`,
        );
      }
    }

    // [2/4] Finalize hollow account keys (`key: null`) & verify SAUCE association
    console.log('\n[2/4] Finalizing hollow account keys & SAUCE HTS token association...');
    const ownerKey = getDeskOwnerPrivateKey();
    const ownerEvm = privateKeyToAccount(ownerKey).address;
    const ownerMirror = await fetchMirrorAccount(ownerEvm);
    if (ownerMirror.exists && ownerMirror.accountId && ownerMirror.tinybars > 0n) {
      const ownerKeyRes = await ensureHederaAccountKeyPopulated({
        accountId: ownerMirror.accountId,
        rawPrivateKey: ownerKey,
      });
      console.log(
        ownerKeyRes.alreadyPopulated
          ? `  - ${ensCfg.parentDomain} (${ownerKeyRes.accountId}): key populated (${ownerKeyRes.keyType})`
          : `  -> Populated hollow key for ${ensCfg.parentDomain} (${ownerKeyRes.accountId}): tx=${ownerKeyRes.txId} (${ownerKeyRes.keyType ?? 'pending mirror'})`,
      );
    }

    const macroKey = getAgentPrivateKey('macro');
    const macroEvm = privateKeyToAccount(macroKey).address;
    const macroMirror = await waitForMirrorAccount(macroEvm);
    if (!macroMirror.accountId) {
      throw new Error(`Could not resolve Hedera Account ID for macro (${macroEvm}).`);
    }
    const macroKeyRes = await ensureHederaAccountKeyPopulated({
      accountId: macroMirror.accountId,
      rawPrivateKey: macroKey,
    });
    console.log(
      macroKeyRes.alreadyPopulated
        ? `  - macro (${macroKeyRes.accountId}): key populated (${macroKeyRes.keyType})`
        : `  -> Populated hollow key for macro (${macroKeyRes.accountId}): tx=${macroKeyRes.txId} (${macroKeyRes.keyType ?? 'pending mirror'})`,
    );

    const assoc = await ensureSauceTokenAssociated({
      accountId: macroMirror.accountId,
      rawPrivateKey: macroKey,
    });
    if (assoc.alreadyAssociated) {
      console.log(`  -> macro (${macroMirror.accountId}) ready for SAUCE transfers (auto/associated).`);
    } else {
      console.log(`  -> Associated SAUCE (0.0.1183558) for ${macroMirror.accountId}: tx=${assoc.txId}`);
    }

    // [3/4] Create HCS Audit Topic if missing
    console.log('\n[3/4] Checking HCS Audit Topic...');
    let topicId = hederaCfg.hcsTopicId;
    if (topicId) {
      console.log(`  -> Using existing HEDERA_HCS_TOPIC_ID=${topicId}`);
      console.log(`     HashScan: ${hashscanTopicUrl(topicId)}`);
    } else {
      const created = await createAuditTopic(
        operator.client,
        `DarwinDesk Audit (${ensCfg.parentDomain})`,
      );
      topicId = created.topicId;
      console.log(`  -> Created new HCS Audit Topic: ${topicId}`);
      console.log(`     Tx: ${created.transactionId}`);
      console.log(`     HashScan: ${created.explorerUrl}`);
    }

    // [4/4] Live SaucerSwap Testnet quote verification
    console.log('\n[4/4] Checking SaucerSwap V1RouterV3 (0.0.19264) HBAR -> SAUCE liquidity...');
    const quote = await getSaucePoolQuote('0.1');
    console.log(
      `  -> Live quote: 0.1 HBAR = ${quote.expectedOutSauce} SAUCE (router ${quote.routerId})`,
    );

    const finalAccounts = await resolveDeskHederaAccounts();
    console.log('\n[Resolved Hedera Accounts]');
    for (const acc of finalAccounts) {
      console.log(
        `  - ${acc.ensName}: ${acc.accountId ?? 'pending'} | ${acc.hbarBalance} HBAR | ${acc.sauceBalance} SAUCE | ${hashscanAccountUrl(acc.accountId ?? acc.evmAddress)}`,
      );
    }

    console.log('\n------------------------------------------------------------');
    console.log('Add/update these lines in your .env.local:');
    console.log(`HEDERA_HCS_TOPIC_ID=${topicId}`);
    if (!hederaCfg.operatorId) {
      console.log(`# Optional explicit operator (otherwise DESK_OWNER / macro are auto-resolved):`);
      console.log(`# HEDERA_OPERATOR_ID=${operator.accountId}`);
    }
    console.log('------------------------------------------------------------\n');
  } finally {
    operator.client.close();
  }
}

main().catch((err) => {
  console.error('\n[hedera:bootstrap FAILED]', err);
  process.exit(1);
});
