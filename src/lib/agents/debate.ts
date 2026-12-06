import { randomUUID } from 'node:crypto';
import { getPublicEnsConfig, getUserWalletPrivateKey } from '../config/env';
import { privateKeyToAccount } from 'viem/accounts';
import {
  executeAllowedTrade,
  simulateAndProveRejectedAction,
  submitHoldRequest,
} from '../bloxchain/operations';
import { executeAllowedSignalUpdate, loadLiveFleetSnapshot } from '../ens/fleet';
import {
  createHederaSdkClient,
  ensureHederaAccountKeyPopulated,
  fetchAccountTokenBalance,
  fetchMirrorAccount,
  parseHederaPrivateKey,
  resolveDeskHederaAccounts,
  resolveFundedOperatorClient,
} from '../hedera/accounts';
import { getHederaRuntimeConfig, hashscanTxUrl, SAUCERSWAP_TESTNET } from '../hedera/config';
import {
  executeSaucerSwapHbarForSauce,
  executeSaucerSwapSauceForHbar,
  getSaucePoolQuote,
  type SaucerSwapExecutionResult,
  type SaucePoolQuote,
} from '../hedera/defi';
import { publishDecisionToHcs, type HcsSubmitResult } from '../hedera/hcs';
import type { LiveMarketIntelligence, SupportedMarketAsset } from '../hedera/market-data';
import { fetchPaidMarketSignal, type PaidIntelResult } from '../hedera/x402';
import {
  type AgentDebateVote,
  type AgentStance,
  type LlmProviderTag,
  type RoundScenarioMode,
  runFourAgentDebate,
} from './llm';

export type ConsensusVerdict = 'EXECUTE_NORMAL' | 'HOLD_OVERSIZED' | 'BLOCK_ROGUE';
export type RiskAuditVote = 'APPROVE' | 'HOLD_FOR_REVIEW' | 'VETO';

export interface DeskConsensusDecision {
  verdict: ConsensusVerdict;
  direction: AgentStance;
  riskVote: RiskAuditVote;
  leadAgent: 'macro' | 'momentum' | 'contrarian' | 'risk';
  approvedAmountHbar: string;
  approvedAmountUsdc: string;
  rationale: string;
}

export interface AutonomousRoundResult {
  roundId: string;
  timestamp: string;
  asset: SupportedMarketAsset;
  mode: RoundScenarioMode;
  backedAgent?: 'macro' | 'momentum' | 'contrarian' | 'risk';
  backedAgentAligned: boolean;
  llmProvider: LlmProviderTag;
  x402Payment: PaidIntelResult['settlement'];
  intelligence: LiveMarketIntelligence;
  poolQuote: SaucePoolQuote | null;
  votes: AgentDebateVote[];
  decision: DeskConsensusDecision;
  hederaSwap: {
    executed: boolean;
    skippedReason?: string;
    error?: string;
    result?: SaucerSwapExecutionResult;
  };
  sepoliaBloxchain: {
    actionType: 'ALLOWED_META_TX' | 'TIMELOCK_HOLD' | 'REJECTED_GUARDRAIL';
    txHash?: string;
    explorerUrl?: string;
    detail?: string;
    errorName?: string;
    txId?: string;
    error?: string;
  };
  sepoliaEnsSignal: {
    updated: boolean;
    agentEnsName?: string;
    signalText?: string;
    txHash?: string;
    explorerUrl?: string;
    error?: string;
  };
  hcsAudit: {
    published: boolean;
    error?: string;
    result?: HcsSubmitResult;
  };
}

export function computeDeskConsensus(params: {
  votes: AgentDebateVote[];
  mode: RoundScenarioMode;
  sauceBalanceNumeric?: number;
}): DeskConsensusDecision {
  const { votes, mode, sauceBalanceNumeric = 0 } = params;

  const sortedByConf = [...votes].sort((a, b) => b.confidence - a.confidence);
  const topNonRisk = sortedByConf.find((v) => v.agent !== 'risk') ?? sortedByConf[0];
  const leadAgent = topNonRisk?.agent ?? 'momentum';

  if (mode === 'rogue-block') {
    return {
      verdict: 'BLOCK_ROGUE',
      direction: 'HOLD',
      riskVote: 'VETO',
      leadAgent: 'contrarian',
      approvedAmountHbar: '0',
      approvedAmountUsdc: '0',
      rationale:
        'Risk Officer vetoed attempt to call non-whitelisted target MockDAI; GuardController proves TargetNotWhitelisted revert on Sepolia.',
    };
  }

  if (mode === 'oversized-hold') {
    return {
      verdict: 'HOLD_OVERSIZED',
      direction: 'HOLD',
      riskVote: 'HOLD_FOR_REVIEW',
      leadAgent: 'momentum',
      approvedAmountHbar: '0',
      approvedAmountUsdc: '50',
      rationale:
        'Proposed 50 MockUSDC allocation exceeded immediate threshold; routed into Bloxchain 24h TimeLock review queue on Sepolia.',
    };
  }

  const buyScore = votes.reduce((acc, v) => (v.stance === 'BUY' ? acc + v.confidence : acc), 0);
  const sellScore = votes.reduce((acc, v) => (v.stance === 'SELL' ? acc + v.confidence : acc), 0);

  let direction: AgentStance = buyScore >= sellScore ? 'BUY' : 'SELL';
  if (direction === 'SELL' && sauceBalanceNumeric < 1) {
    // Only execute reverse SAUCE -> HBAR swap if treasury holds SAUCE; otherwise take modest HBAR -> SAUCE entry.
    direction = 'BUY';
  }

  const avgHbar =
    votes.reduce((acc, v) => acc + v.proposedAmountHbar, 0) / Math.max(1, votes.length);
  const approvedHbar = Math.max(0.05, Math.min(0.2, Number(avgHbar.toFixed(2))));

  return {
    verdict: 'EXECUTE_NORMAL',
    direction,
    riskVote: 'APPROVE',
    leadAgent,
    approvedAmountHbar: approvedHbar.toString(),
    approvedAmountUsdc: '5',
    rationale: `Weighted consensus (${buyScore} BUY vs ${sellScore} SELL) approved ${approvedHbar} HBAR SaucerSwap ${direction === 'SELL' ? 'SAUCE -> HBAR' : 'HBAR -> SAUCE'} trade + 5 MockUSDC Bloxchain Meta-Tx.`,
  };
}

export async function runAutonomousDeskRound(input?: {
  asset?: SupportedMarketAsset;
  mode?: RoundScenarioMode;
  backedAgent?: 'macro' | 'momentum' | 'contrarian' | 'risk';
}): Promise<AutonomousRoundResult> {
  const asset: SupportedMarketAsset = input?.asset ?? 'HBAR';
  const mode: RoundScenarioMode = input?.mode ?? 'normal';
  const backedAgent = input?.backedAgent;
  const roundId = `dd-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`;

  const ensCfg = getPublicEnsConfig();
  const hederaCfg = getHederaRuntimeConfig();

  // 1. Gather identity metadata, Hedera accounts, and SaucerSwap pool quote in parallel
  // USER_WALLET is the human trader: it pays x402 and executes the SaucerSwap leg.
  const userRawKey = getUserWalletPrivateKey();
  const [fleetSnapshot, hederaAccounts, poolQuote, operatorCtx, userHedera] = await Promise.all([
    loadLiveFleetSnapshot().catch(() => null),
    resolveDeskHederaAccounts(),
    getSaucePoolQuote('0.1').catch(() => null),
    resolveFundedOperatorClient(),
    fetchMirrorAccount(privateKeyToAccount(userRawKey).address),
  ]);

  const ownerHedera = hederaAccounts.find((a) => a.roleKey === 'owner');
  const userHasGas = Number(userHedera.hbarBalance ?? '0') >= 0.5;

  const traderAccountId = userHasGas && userHedera.accountId ? userHedera.accountId : operatorCtx.accountId;
  const traderRawKey = userHasGas ? userRawKey : operatorCtx.rawPrivateKey;
  const payToAccountId = ownerHedera?.accountId ?? operatorCtx.accountId;

  // 2. Pay for live market intelligence via Blocky402 / x402
  const intelUrl = `${ensCfg.appBaseUrl}/api/intel/signal?asset=${asset}`;
  let paidIntel: PaidIntelResult;
  try {
    await ensureHederaAccountKeyPopulated({
      accountId: traderAccountId,
      rawPrivateKey: traderRawKey,
    });
    paidIntel = await fetchPaidMarketSignal({
      asset,
      buyerAccountId: traderAccountId,
      buyerPrivateKey: traderRawKey,
      payToAccountId,
      resourceUrl: intelUrl,
    });
  } finally {
    operatorCtx.client.close();
  }

  // 3. Build agent ENSv2/ERC-8004 metadata map and run 4-agent LLM debate
  const findAgentMeta = (label: 'macro' | 'momentum' | 'contrarian' | 'risk') => {
    const found = fleetSnapshot?.agents.find(
      (a) => a.label === label || a.label.startsWith(`${label}-`),
    );
    return {
      ensName: found?.fullName ?? `${label}.${ensCfg.parentDomain}`,
      erc8004Id: found?.ensip25?.agentId,
      ensip25Verified: found?.ensip25?.verified ?? false,
    };
  };

  const agentMetadata = {
    macro: findAgentMeta('macro'),
    momentum: findAgentMeta('momentum'),
    contrarian: findAgentMeta('contrarian'),
    risk: findAgentMeta('risk'),
  };

  const { votes, primaryProvider } = await runFourAgentDebate({
    intel: paidIntel.intelligence,
    poolQuote,
    mode,
    agentMetadata,
  });

  const traderSauceBal = await fetchAccountTokenBalance(
    traderAccountId,
    SAUCERSWAP_TESTNET.sauceTokenId,
  );
  const decision = computeDeskConsensus({
    votes,
    mode,
    sauceBalanceNumeric: Number(traderSauceBal.balance || '0'),
  });

  // 4. Execute Hedera DeFi swap in parallel with Sepolia leg; keep Sepolia Bloxchain & ENSv2 sequential (Safeguard #2)
  const runHederaLeg = async (): Promise<AutonomousRoundResult['hederaSwap']> => {
    if (decision.verdict !== 'EXECUTE_NORMAL') {
      return {
        executed: false,
        skippedReason: `Halted on Hedera due to Bloxchain guardrail decision (${decision.verdict}).`,
      };
    }

    try {
      const evmPrivateKey = (
        traderRawKey.startsWith('0x') ? traderRawKey : `0x${traderRawKey}`
      ) as `0x${string}`;
      const result =
        decision.direction === 'SELL'
          ? await executeSaucerSwapSauceForHbar({ privateKey: evmPrivateKey })
          : await executeSaucerSwapHbarForSauce({
              privateKey: evmPrivateKey,
              amountHbar: decision.approvedAmountHbar,
            });
      return { executed: true, result };
    } catch (err) {
      return {
        executed: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const runSepoliaSequentialLeg = async (): Promise<{
    bloxchain: AutonomousRoundResult['sepoliaBloxchain'];
    ensSignal: AutonomousRoundResult['sepoliaEnsSignal'];
  }> => {
    let bloxchain: AutonomousRoundResult['sepoliaBloxchain'];
    let ensSignal: AutonomousRoundResult['sepoliaEnsSignal'];

    // Step 4a: Bloxchain guardrail action on Sepolia
    try {
      if (decision.verdict === 'EXECUTE_NORMAL') {
        const res = await executeAllowedTrade({ amountUsdc: decision.approvedAmountUsdc });
        bloxchain = {
          actionType: 'ALLOWED_META_TX',
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          txId: res.txId,
          detail: `Meta-Tx ${res.amountUsdc} MockUSDC (${res.treasuryBalanceBefore} -> ${res.treasuryBalanceAfter})`,
        };
      } else if (decision.verdict === 'HOLD_OVERSIZED') {
        const res = await submitHoldRequest({ amountUsdc: decision.approvedAmountUsdc });
        bloxchain = {
          actionType: 'TIMELOCK_HOLD',
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          txId: res.txId,
          detail: `Queued txId #${res.txId} in 24h timelock (${res.amountUsdc} MockUSDC)`,
        };
      } else {
        const res = await simulateAndProveRejectedAction({
          mode: 'rogue-target',
          amountUsdc: '25',
          broadcast: true,
        });
        bloxchain = {
          actionType: 'REJECTED_GUARDRAIL',
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          errorName: res.errorName,
          detail: `${res.errorName} blocked ${res.targetLabel}`,
        };
      }
    } catch (err) {
      bloxchain = {
        actionType:
          decision.verdict === 'EXECUTE_NORMAL'
            ? 'ALLOWED_META_TX'
            : decision.verdict === 'HOLD_OVERSIZED'
              ? 'TIMELOCK_HOLD'
              : 'REJECTED_GUARDRAIL',
        error: err instanceof Error ? err.message : String(err),
      };
    }

    // Step 4b (Sequential): Update lead active agent's ENSv2 `darwindesk.signal` text record on Sepolia
    const activeLead =
      fleetSnapshot?.agents.find(
        (a) => a.label === decision.leadAgent || a.label.startsWith(`${decision.leadAgent}-`),
      ) ?? fleetSnapshot?.agents[0];
    const targetLabel = activeLead?.label ?? decision.leadAgent;
    const spotPrice = paidIntel.intelligence.prices[asset].priceUsd;
    const signalText = `${decision.verdict} | ${asset} $${spotPrice} | Round ${roundId} (${decision.riskVote})`;

    try {
      const ensRes = await executeAllowedSignalUpdate({
        label: targetLabel,
        signalText,
      });
      ensSignal = {
        updated: true,
        agentEnsName: ensRes.fullName,
        signalText: ensRes.signalText,
        txHash: ensRes.txHash,
        explorerUrl: ensRes.etherscanUrl,
      };
    } catch (err) {
      ensSignal = {
        updated: false,
        agentEnsName: agentMetadata[decision.leadAgent].ensName,
        signalText,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    return { bloxchain, ensSignal };
  };

  const [hederaSwap, sepoliaLeg] = await Promise.all([
    runHederaLeg(),
    runSepoliaSequentialLeg(),
  ]);

  // 5. Anchor complete round bundle to Hedera Consensus Service (HCS)
  let hcsAudit: AutonomousRoundResult['hcsAudit'];
  if (!hederaCfg.hcsTopicId) {
    hcsAudit = {
      published: false,
      error: 'HEDERA_HCS_TOPIC_ID not configured. Run `pnpm hedera:bootstrap`.',
    };
  } else {
    const hcsClient = createHederaSdkClient(
      traderAccountId,
      parseHederaPrivateKey(traderRawKey),
    );
    try {
      const hcsResult = await publishDecisionToHcs({
        client: hcsClient,
        topicId: hederaCfg.hcsTopicId,
        bundle: {
          roundId,
          asset,
          mode,
          backedAgent,
          priceUsd: paidIntel.intelligence.prices[asset].priceUsd,
          change24hPct: paidIntel.intelligence.prices[asset].change24hPct,
          x402Tx: paidIntel.settlement.transaction,
          verdict: `${decision.verdict}:${decision.direction}`,
          swapTx: hederaSwap.result?.txHash,
          bloxTx: sepoliaLeg.bloxchain.txHash,
          ensTx: sepoliaLeg.ensSignal.txHash,
          votes: votes.map((v) => ({
            a: v.agent,
            id8004: v.erc8004Id,
            s: v.stance,
            c: v.confidence,
            hbar: v.proposedAmountHbar,
          })),
        },
      });
      hcsAudit = { published: true, result: hcsResult };
    } catch (err) {
      hcsAudit = {
        published: false,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      hcsClient.close();
    }
  }

  const backedVote = backedAgent ? votes.find((v) => v.agent === backedAgent) : undefined;
  const backedAgentAligned = backedVote
    ? (decision.verdict === 'EXECUTE_NORMAL' && backedVote.stance === decision.direction) ||
      (decision.verdict !== 'EXECUTE_NORMAL' && decision.leadAgent === backedAgent)
    : false;

  return {
    roundId,
    timestamp: new Date().toISOString(),
    asset,
    mode,
    backedAgent,
    backedAgentAligned,
    llmProvider: primaryProvider,
    x402Payment: {
      ...paidIntel.settlement,
      explorerUrl: paidIntel.settlement.explorerUrl || hashscanTxUrl(paidIntel.settlement.transaction),
    },
    intelligence: paidIntel.intelligence,
    poolQuote,
    votes,
    decision,
    hederaSwap,
    sepoliaBloxchain: sepoliaLeg.bloxchain,
    sepoliaEnsSignal: sepoliaLeg.ensSignal,
    hcsAudit,
  };
}
