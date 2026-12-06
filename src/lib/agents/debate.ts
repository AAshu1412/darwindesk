import { randomUUID } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import {
  type RejectedActionProof,
  simulateAndProveRejectedAction,
  submitHoldRequest,
} from '../bloxchain/operations';
import { getPublicEnsConfig, getUserWalletPrivateKey } from '../config/env';
import { type DeskPolicy, FLEET_AGENTS, type FleetAgentId, ROGUE_CALLERS } from '../config/fleet';
import {
  FIXED_INSTANT_TRADE_CAP_HBAR,
  getSepoliaVaultTokens,
  HEDERA_ASSETS,
  type HederaAssetSymbol,
  isTradableHederaSymbol,
  MIN_INSTANT_TRADE_HBAR,
  type TradableHederaSymbol,
  type WhitelistedVaultSymbol,
} from '../config/tokens';
import { getFixedDeskPolicy } from '../desk/policy';
import { executeAgentRecordsUpdate, loadLiveFleetSnapshot } from '../ens/fleet';
import {
  createHederaSdkClient,
  ensureHederaAccountKeyPopulated,
  fetchAccountTokenBalance,
  fetchMirrorAccount,
  parseHederaPrivateKey,
  resolveDeskHederaAccounts,
  resolveFundedOperatorClient,
} from '../hedera/accounts';
import { getHederaRuntimeConfig, hashscanTxUrl } from '../hedera/config';
import {
  executeSaucerSwap,
  getSaucePoolQuote,
  type SaucePoolQuote,
  type SaucerSwapExecutionResult,
} from '../hedera/defi';
import { fetchRecentHcsDecisions, type HcsSubmitResult, publishDecisionToHcs } from '../hedera/hcs';
import type { LiveMarketIntelligence } from '../hedera/market-data';
import { fetchPaidMarketSignal, type PaidIntelResult } from '../hedera/x402';
import { decideTrade, planRound, type RoundPlan, type TradeDecision } from './execution-plan';
import {
  type AgentDebateVote,
  type AgentStance,
  type LlmProviderTag,
  type MarketRegime,
  type RoundScenarioMode,
  runFourAgentDebate,
} from './llm';
import {
  type AgentScore,
  formatPnl,
  parseHcsRounds,
  pickPruneCandidate,
  type PruneDecision,
  scoreAgentsFromHistory,
} from './scoring';

/** HBAR kept in USER_WALLET for x402 fees, HCS and swap gas. */
const HBAR_GAS_RESERVE = 1;

/** Scenario 2 vault tokens map to the live market that drives the debate. */
const VAULT_INTEL_ASSET: Record<WhitelistedVaultSymbol, HederaAssetSymbol> = {
  MockUSDC: 'USDC',
  MockWETH: 'ETH',
  MockWBTC: 'BTC',
};

export type RogueTarget = 'mockdai' | FleetAgentId;

export interface DeskConsensusDecision {
  direction: AgentStance;
  /** Highest-confidence non-risk agent that voted with the consensus direction. */
  leadAgent: FleetAgentId;
  leadLabel: string;
  notionalHbar: number;
  buyScore: number;
  sellScore: number;
  holdScore: number;
}

export interface EnsRecordUpdate {
  label: string;
  fullName?: string;
  records: Record<string, string>;
  txHash?: string;
  explorerUrl?: string;
  error?: string;
}

export interface AutonomousRoundResult {
  roundId: string;
  roundNumber: number;
  timestamp: string;
  asset: HederaAssetSymbol;
  mode: RoundScenarioMode;
  policy: DeskPolicy;
  plan: RoundPlan;
  llmProvider: LlmProviderTag;
  x402Payment: PaidIntelResult['settlement'];
  intelligence: LiveMarketIntelligence;
  poolQuote: SaucePoolQuote | null;
  votes: AgentDebateVote[];
  regimeRead: string;
  consensus: DeskConsensusDecision;
  requestedAmountHbar?: number;
  trade: TradeDecision;
  hederaSwap: {
    executed: boolean;
    pendingConfirmation?: boolean;
    error?: string;
    result?: SaucerSwapExecutionResult;
  };
  vaultAction?: {
    actionType: 'TIMELOCK_HOLD' | 'REJECTED_GUARDRAIL';
    token?: WhitelistedVaultSymbol;
    amount?: string;
    txHash?: string;
    explorerUrl?: string;
    txId?: string;
    releaseAtIso?: string;
    errorName?: string;
    detail?: string;
    error?: string;
  };
  ensUpdates: EnsRecordUpdate[];
  scores: Record<string, AgentScore>;
  pruneDecision: PruneDecision | null;
  hcsAudit: {
    published: boolean;
    error?: string;
    result?: HcsSubmitResult;
  };
}

export function computeDeskConsensus(
  votes: AgentDebateVote[],
): DeskConsensusDecision {
  const score = (s: AgentStance) => votes.reduce((acc, v) => (v.stance === s ? acc + v.confidence : acc), 0);
  const buyScore = score('BUY');
  const sellScore = score('SELL');
  const holdScore = score('HOLD');
  const direction: AgentStance =
    holdScore > buyScore && holdScore > sellScore ? 'HOLD' : buyScore >= sellScore ? 'BUY' : 'SELL';

  const byConf = [...votes].sort((a, b) => b.confidence - a.confidence);
  const lead =
    byConf.find((v) => v.agent !== 'risk' && v.stance === direction) ??
    byConf.find((v) => v.agent !== 'risk') ??
    byConf[0];

  const backers = votes.filter((v) => v.stance === direction);
  const avg = backers.reduce((acc, v) => acc + v.proposedAmountHbar, 0) / Math.max(1, backers.length);
  const notionalHbar = direction === 'HOLD' ? 0 : Number(Math.max(0.05, Math.min(0.25, avg)).toFixed(3));

  return {
    direction,
    leadAgent: lead?.agent ?? 'momentum',
    leadLabel: lead?.label ?? 'momentum',
    notionalHbar,
    buyScore,
    sellScore,
    holdScore,
  };
}

/** "REGIME: risk-on | <catalyst> | Round N" */
export function formatRegimeSignal(regime: MarketRegime | undefined, catalyst: string, roundNumber: number): string {
  const clean = catalyst.replace(/\|/g, '/').trim().slice(0, 60) || 'live market telemetry';
  return `REGIME: ${regime ?? 'chop'} | ${clean} | Round ${roundNumber}`;
}

export async function runAutonomousDeskRound(input?: {
  asset?: HederaAssetSymbol;
  mode?: RoundScenarioMode;
  amountHbar?: number | string;
  executeSwap?: boolean;
  vaultToken?: WhitelistedVaultSymbol;
  vaultAmount?: string;
  rogueTarget?: RogueTarget;
}): Promise<AutonomousRoundResult> {
  // Fixed read-only instant trade cap (0.15 HBAR); kill switch removed.
  const policy = getFixedDeskPolicy();

  const mode: RoundScenarioMode = input?.mode ?? 'normal';
  let requestedAmountHbar: number | undefined;
  if (mode === 'normal' && input?.amountHbar !== undefined) {
    const parsedAmount =
      typeof input.amountHbar === 'number' ? input.amountHbar : Number(String(input.amountHbar).trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount < MIN_INSTANT_TRADE_HBAR) {
      throw new Error(`Trade amount must be at least ${MIN_INSTANT_TRADE_HBAR.toFixed(2)} HBAR.`);
    }
    requestedAmountHbar = parsedAmount;
  }
  const vaultToken: WhitelistedVaultSymbol = input?.vaultToken ?? 'MockUSDC';
  const asset: HederaAssetSymbol =
    mode === 'oversized-hold' ? VAULT_INTEL_ASSET[vaultToken] : (input?.asset ?? 'HBAR');
  const plan = planRound(mode, asset);
  const roundId = `dd-${Date.now().toString(36)}-${randomUUID().slice(0, 4)}`;

  const ensCfg = getPublicEnsConfig();
  const hederaCfg = getHederaRuntimeConfig();

  // 1. Identity metadata, accounts, pool quote and HCS history in parallel.
  const userRawKey = getUserWalletPrivateKey();
  const [fleetSnapshot, hederaAccounts, poolQuote, operatorCtx, userHedera, hcsHistory] = await Promise.all([
    loadLiveFleetSnapshot().catch(() => null),
    resolveDeskHederaAccounts(),
    getSaucePoolQuote('0.1').catch(() => null),
    resolveFundedOperatorClient(),
    fetchMirrorAccount(privateKeyToAccount(userRawKey).address),
    fetchRecentHcsDecisions(hederaCfg.hcsTopicId, 100),
  ]);

  const ownerHedera = hederaAccounts.find((a) => a.roleKey === 'owner');
  const userHasGas = Number(userHedera.hbarBalance ?? '0') >= 0.5;
  const traderAccountId = userHasGas && userHedera.accountId ? userHedera.accountId : operatorCtx.accountId;
  const traderRawKey = userHasGas ? userRawKey : operatorCtx.rawPrivateKey;
  const payToAccountId = ownerHedera?.accountId ?? operatorCtx.accountId;

  // 2. USER_WALLET buys live intel from DESK_OWNER via Blocky402 / x402.
  let paidIntel: PaidIntelResult;
  try {
    await ensureHederaAccountKeyPopulated({ accountId: traderAccountId, rawPrivateKey: traderRawKey });
    paidIntel = await fetchPaidMarketSignal({
      asset,
      buyerAccountId: traderAccountId,
      buyerPrivateKey: traderRawKey,
      payToAccountId,
      resourceUrl: `${ensCfg.appBaseUrl}/api/intel/signal?asset=${asset}`,
    });
  } finally {
    operatorCtx.client.close();
  }
  const prices = paidIntel.intelligence.prices;

  // 3. Fleet debate (labels come from the live ENS fleet so generations score separately).
  const agentMetadata = Object.fromEntries(
    FLEET_AGENTS.map((a) => {
      const found = fleetSnapshot?.agents.find((x) => x.label === a.label || x.label.startsWith(`${a.label}-v`));
      return [
        a.id,
        {
          label: found?.label ?? a.label,
          ensName: found?.fullName ?? `${a.ensSubname}.${ensCfg.parentDomain}`,
          erc8004Id: found?.ensip25?.agentId,
          ensip25Verified: found?.ensip25?.verified ?? false,
        },
      ];
    }),
  ) as Record<FleetAgentId, { label: string; ensName: string; erc8004Id?: string; ensip25Verified?: boolean }>;

  const { votes, primaryProvider } = await runFourAgentDebate({
    intel: paidIntel.intelligence,
    poolQuote,
    mode,
    agentMetadata,
  });
  const consensus = computeDeskConsensus(votes);
  const regimeVote = votes.find((v) => v.agent === 'regime');

  // 4. Honest trade decision against USER_WALLET's real inventory (Scenario 1 only).
  let trade: TradeDecision;
  if (mode === 'oversized-hold') {
    trade = { code: 'HOLD_CONSENSUS', reason: `Scenario 2: ${vaultToken} request routed to the Bloxchain 24h timelock. No swap.` };
  } else if (mode === 'rogue-block') {
    trade = { code: 'HOLD_CONSENSUS', reason: 'Scenario 3: guardrail rejection proof only. Execution halted, no swap.' };
  } else {
    const tokenBal = async (sym: TradableHederaSymbol) => {
      if (!userHedera.accountId) return 0;
      if (sym === 'HBAR') return Math.max(0, Number(userHedera.hbarBalance) - HBAR_GAS_RESERVE);
      const meta = HEDERA_ASSETS[sym];
      return Number((await fetchAccountTokenBalance(userHedera.accountId, meta.tokenId!, meta.decimals)).balance);
    };
    const [hbar, sauce, usdc] = plan.swap ? await Promise.all([tokenBal('HBAR'), tokenBal('SAUCE'), tokenBal('USDC')]) : [0, 0, 0];
    trade = decideTrade({
      asset,
      direction: consensus.direction,
      notionalHbar: requestedAmountHbar ?? consensus.notionalHbar,
      policy,
      inventory: { HBAR: hbar, SAUCE: sauce, USDC: usdc },
      pricesUsd: { HBAR: prices.HBAR.priceUsd, SAUCE: prices.SAUCE.priceUsd, USDC: prices.USDC.priceUsd },
    });
  }

  // 5. Score agents from HCS history (this round's price resolves the previous calls).
  const history = parseHcsRounds(hcsHistory.map((m) => m.parsedJson));
  const roundNumber = history.length + 1;
  const nowTs = Math.floor(Date.now() / 1000);
  const scores = scoreAgentsFromHistory(history, { asset, priceUsd: prices[asset].priceUsd, ts: nowTs });
  const activeLabels = Object.values(agentMetadata).map((m) => m.label);
  const pruneDecision = pickPruneCandidate(scores, policy, activeLabels);

  // 6. Hedera swap (only on EXECUTE; Scenario 1 two-step mode waits for explicit user confirmation).
  const runHederaLeg = async (): Promise<AutonomousRoundResult['hederaSwap']> => {
    if (trade.code !== 'EXECUTE' || !trade.tokenIn || !trade.tokenOut || !trade.amountIn) {
      return { executed: false };
    }
    if (input?.executeSwap === false) {
      return { executed: false, pendingConfirmation: true };
    }
    try {
      const pk = (userRawKey.startsWith('0x') ? userRawKey : `0x${userRawKey}`) as `0x${string}`;
      const result = await executeSaucerSwap({
        privateKey: pk,
        tokenIn: trade.tokenIn,
        tokenOut: trade.tokenOut,
        amountIn: trade.amountIn,
      });
      return { executed: true, result };
    } catch (err) {
      return { executed: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const runVaultAction = async (): Promise<AutonomousRoundResult['vaultAction']> => {
    if (plan.vaultHold) {
      const amount = input?.vaultAmount?.trim() || getSepoliaVaultTokens()[vaultToken].defaultOversizedAmount;
      try {
        const res = await submitHoldRequest({ token: vaultToken, amount });
        return {
          actionType: 'TIMELOCK_HOLD',
          token: vaultToken,
          amount,
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          txId: res.txId,
          releaseAtIso: res.releaseAtIso,
          detail: `USER_WALLET queued ${amount} ${vaultToken} as txId #${res.txId} in the 24h timelock`,
        };
      } catch (err) {
        return { actionType: 'TIMELOCK_HOLD', token: vaultToken, amount, error: err instanceof Error ? err.message : String(err) };
      }
    }
    if (plan.rejectProof) {
      const target = input?.rogueTarget ?? 'mockdai';
      try {
        const res: RejectedActionProof =
          target === 'mockdai'
            ? await simulateAndProveRejectedAction({ mode: 'rogue-target', amount: '25', broadcast: true })
            : await simulateAndProveRejectedAction({ mode: 'unauthorized-caller', caller: target, amount: '25', broadcast: true });
        return {
          actionType: 'REJECTED_GUARDRAIL',
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          errorName: res.errorName,
          detail: `${res.errorName}: ${res.callerEnsName} -> ${res.targetLabel}`,
        };
      } catch (err) {
        return { actionType: 'REJECTED_GUARDRAIL', error: err instanceof Error ? err.message : String(err) };
      }
    }
    return undefined;
  };

  // ENS writes: regime publishes its read; the lead agent publishes signal + pnl (one multicall each).
  const regimeLabel = agentMetadata.regime.label;
  const regimeRead = formatRegimeSignal(regimeVote?.regime, regimeVote?.keyCatalyst ?? '', roundNumber);
  const leadSignal = `${consensus.direction} ${asset} @ $${prices[asset].priceUsd} | ${trade.code} | Round ${roundNumber}`;
  const ensPlan = new Map<string, Record<string, string>>();
  ensPlan.set(regimeLabel, { 'darwindesk.signal': regimeRead });
  const leadRecords = {
    'darwindesk.signal': leadSignal,
    'darwindesk.pnl': formatPnl(scores[consensus.leadLabel]),
  };
  if (consensus.leadLabel === regimeLabel) {
    ensPlan.set(regimeLabel, { ...leadRecords, 'darwindesk.signal': regimeRead });
  } else {
    ensPlan.set(consensus.leadLabel, leadRecords);
  }

  const runEnsWrites = () =>
    Promise.all(
      [...ensPlan.entries()].map(async ([label, records]): Promise<EnsRecordUpdate> => {
        try {
          const res = await executeAgentRecordsUpdate({ label, records });
          return { label, fullName: res.fullName, records, txHash: res.txHash, explorerUrl: res.etherscanUrl };
        } catch (err) {
          return { label, records, error: err instanceof Error ? err.message : String(err) };
        }
      }),
    );

  // A rogue agent caller signs on Sepolia too: run its ENS write after the revert proof to avoid nonce clashes.
  const rogueAgent =
    plan.rejectProof && input?.rogueTarget && input.rogueTarget !== 'mockdai' && ROGUE_CALLERS.includes(input.rogueTarget)
      ? input.rogueTarget
      : null;
  const ensSignerClash = rogueAgent !== null && [...ensPlan.keys()].some((l) => l.replace(/-v\d+$/, '') === rogueAgent);

  const runSepoliaLeg = async () => {
    if (ensSignerClash) {
      const vaultAction = await runVaultAction();
      return { vaultAction, ensUpdates: await runEnsWrites() };
    }
    const [vaultAction, ensUpdates] = await Promise.all([runVaultAction(), runEnsWrites()]);
    return { vaultAction, ensUpdates };
  };

  const [hederaSwap, sepoliaLeg] = await Promise.all([runHederaLeg(), runSepoliaLeg()]);
  const leadEns = sepoliaLeg.ensUpdates.find((u) => u.label === consensus.leadLabel) ?? sepoliaLeg.ensUpdates[0];

  // 7. Anchor the round to HCS (<= 950 bytes).
  let hcsAudit: AutonomousRoundResult['hcsAudit'];
  if (!hederaCfg.hcsTopicId) {
    hcsAudit = { published: false, error: 'HEDERA_HCS_TOPIC_ID not configured. Run `pnpm hedera:bootstrap`.' };
  } else {
    const hcsClient = createHederaSdkClient(traderAccountId, parseHederaPrivateKey(traderRawKey));
    try {
      const result = await publishDecisionToHcs({
        client: hcsClient,
        topicId: hederaCfg.hcsTopicId,
        bundle: {
          roundId,
          asset,
          mode,
          plan: trade.code,
          pruneLabel: pruneDecision?.label,
          priceUsd: prices[asset].priceUsd,
          change24hPct: prices[asset].change24hPct,
          x402Tx: paidIntel.settlement.transaction,
          verdict: `${mode}:${consensus.direction}`,
          swapTx: hederaSwap.result?.txHash,
          bloxTx: sepoliaLeg.vaultAction?.txHash,
          ensTx: leadEns?.txHash,
          votes: votes.map((v) => ({
            a: v.label,
            id8004: v.erc8004Id,
            s: v.stance,
            c: v.confidence,
            hbar: v.proposedAmountHbar,
          })),
        },
      });
      hcsAudit = { published: true, result };
    } catch (err) {
      hcsAudit = { published: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      hcsClient.close();
    }
  }

  return {
    roundId,
    roundNumber,
    timestamp: new Date().toISOString(),
    asset,
    mode,
    policy,
    plan,
    llmProvider: primaryProvider,
    x402Payment: {
      ...paidIntel.settlement,
      explorerUrl: paidIntel.settlement.explorerUrl || hashscanTxUrl(paidIntel.settlement.transaction),
    },
    intelligence: paidIntel.intelligence,
    poolQuote,
    votes,
    regimeRead,
    consensus,
    requestedAmountHbar,
    trade,
    hederaSwap,
    vaultAction: sepoliaLeg.vaultAction,
    ensUpdates: sepoliaLeg.ensUpdates,
    scores,
    pruneDecision,
    hcsAudit,
  };
}

/**
 * Step 2 execution for Scenario 1: after the user confirms the AI verdict,
 * broadcast the exact approved SaucerSwap V1 swap from USER_WALLET.
 */
export async function executeApprovedDeskTrade(input: {
  roundId?: string;
  tokenIn: TradableHederaSymbol;
  tokenOut: TradableHederaSymbol;
  amountIn: string;
  amountHbar?: number;
}): Promise<{
  roundId?: string;
  executed: boolean;
  result?: SaucerSwapExecutionResult;
  error?: string;
}> {
  if (!isTradableHederaSymbol(input.tokenIn) || !isTradableHederaSymbol(input.tokenOut)) {
    throw new Error('tokenIn and tokenOut must be tradable Hedera assets (HBAR, SAUCE, USDC).');
  }
  if (input.tokenIn === input.tokenOut) {
    throw new Error('tokenIn and tokenOut must be distinct assets.');
  }
  const numericAmountIn = Number(input.amountIn);
  if (!Number.isFinite(numericAmountIn) || numericAmountIn <= 0) {
    throw new Error('amountIn must be a positive finite number.');
  }
  if (input.amountHbar !== undefined) {
    if (!Number.isFinite(input.amountHbar) || input.amountHbar < MIN_INSTANT_TRADE_HBAR) {
      throw new Error(`Trade amount must be at least ${MIN_INSTANT_TRADE_HBAR.toFixed(2)} HBAR.`);
    }
    if (input.amountHbar > FIXED_INSTANT_TRADE_CAP_HBAR + 1e-9) {
      throw new Error(
        `Trade size ${input.amountHbar.toFixed(3)} HBAR exceeds instant trade cap (${FIXED_INSTANT_TRADE_CAP_HBAR.toFixed(2)} HBAR). Route to Bloxchain Vault Hold instead.`,
      );
    }
  } else if (input.tokenIn === 'HBAR') {
    if (numericAmountIn < MIN_INSTANT_TRADE_HBAR) {
      throw new Error(`Trade amount must be at least ${MIN_INSTANT_TRADE_HBAR.toFixed(2)} HBAR.`);
    }
    if (numericAmountIn > FIXED_INSTANT_TRADE_CAP_HBAR + 1e-9) {
      throw new Error(
        `Trade size ${numericAmountIn.toFixed(3)} HBAR exceeds instant trade cap (${FIXED_INSTANT_TRADE_CAP_HBAR.toFixed(2)} HBAR).`,
      );
    }
  }

  const userRawKey = getUserWalletPrivateKey();
  const pk = (userRawKey.startsWith('0x') ? userRawKey : `0x${userRawKey}`) as `0x${string}`;
  try {
    const result = await executeSaucerSwap({
      privateKey: pk,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      amountIn: String(input.amountIn).trim(),
    });
    return { roundId: input.roundId, executed: true, result };
  } catch (err) {
    return {
      roundId: input.roundId,
      executed: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
