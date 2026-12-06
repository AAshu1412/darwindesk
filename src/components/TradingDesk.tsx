'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Check,
  Coins,
  Eye,
  Flame,
  Gauge,
  History,
  Layers,
  Minus,
  Newspaper,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import type { AutonomousRoundResult } from '@/lib/agents/debate';
import type { TradeDecisionCode } from '@/lib/agents/execution-plan';
import type { RoundScenarioMode } from '@/lib/agents/llm';
import { formatPnl } from '@/lib/agents/scoring';
import type { BloxchainTreasuryState } from '@/lib/bloxchain/operations';
import { DEFAULT_OWNER_POLICY, type FleetAgentId, ROGUE_CALLERS } from '@/lib/config/fleet';
import {
  ANALYSIS_ONLY_NOTICE,
  FIXED_INSTANT_TRADE_CAP_HBAR,
  getSepoliaVaultTokens,
  HEDERA_ASSET_SYMBOLS,
  HEDERA_ASSETS,
  MIN_INSTANT_TRADE_HBAR,
  type HederaAssetSymbol,
  type WhitelistedVaultSymbol,
} from '@/lib/config/tokens';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import { sepoliaTxUrl } from '@/lib/ens/addresses';
import type { DeskHederaAccountView } from '@/lib/hedera/accounts';
import { hashscanTopicUrl, hashscanTxUrl } from '@/lib/hedera/config';
import type { SaucePoolQuote } from '@/lib/hedera/defi';
import type { MirrorHcsMessage } from '@/lib/hedera/hcs';
import { parseHcsReplayMessage } from '@/lib/hedera/hcs-replay';
import { readJsonResponse } from '@/lib/http';
import type { LiveMarketIntelligence } from '@/lib/hedera/market-data';
import { PendingHoldsPanel } from './PendingHoldsPanel';
import {
  Button,
  Card,
  Code,
  Disclosure,
  ExtLink,
  Notice,
  Pill,
  Reveal,
  SectionTitle,
  Segmented,
  Skeleton,
  TextInput,
  TONE_BG,
  TONE_TEXT,
  cx,
  type Tone,
} from './ui/kit';
import { formatConsensusTime, formatUsd, toNumber } from './ui/format';
import { formatTimelockFraming } from '@/lib/format';
import type { SharedRiskWatchState } from './PendingHoldsPanel';
import {
  AgentAvatar,
  AnimatedNumber,
  Delta,
  HeroFigure,
  Meter,
  MeterList,
  SegmentedBar,
  StatTile,
  type MeterRow,
  type SegmentPart,
} from './ui/viz';
import { AGENT_ROLES, ROLE_IDENTITY, roleIdentity } from './ui/roles';

export interface HederaStateResponse {
  network: string;
  chainId: number;
  hcsTopicId: string | null;
  hcsTopicUrl: string | null;
  routerId: string;
  sauceTokenId: string;
  bootstrapped: boolean;
  hasFundedAccounts: boolean;
  operatorConfigured: boolean;
  blockyFeePayer: string | null;
  accounts: DeskHederaAccountView[];
  poolQuote: SaucePoolQuote | null;
  intelligence: LiveMarketIntelligence | null;
  recentHcsDecisions: MirrorHcsMessage[];
  checkedAt: string;
}

const SCENARIO_OPTIONS: Array<{
  id: RoundScenarioMode;
  label: string;
  subtitle: string;
  tone: Tone;
}> = [
  {
    id: 'normal',
    label: 'Live Consensus Trade',
    subtitle: 'USER_WALLET buys x402 intel · 4-agent debate · SaucerSwap swap · ENSv2 signal & PnL · HCS',
    tone: 'up',
  },
  {
    id: 'oversized-hold',
    label: 'Oversized Trade → Bloxchain Hold',
    subtitle: 'Vault token request · USER_WALLET executeWithTimeLock · on-chain timelock hold, no swap',
    tone: 'hold',
  },
  {
    id: 'rogue-block',
    label: 'Rogue Agent → Bloxchain Reject',
    subtitle: 'MockDAI target (TargetNotWhitelisted) or zero-role agent (NoPermission), live on Sepolia',
    tone: 'down',
  },
];

const ASSETS: HederaAssetSymbol[] = [...HEDERA_ASSET_SYMBOLS];
const VAULT_TOKENS: WhitelistedVaultSymbol[] = ['MockUSDC', 'MockWETH', 'MockWBTC'];
type RogueChoice = 'mockdai' | FleetAgentId;

const PIPELINE_BY_MODE: Record<RoundScenarioMode, string[]> = {
  normal: ['Blocky402 x402 Signal', '4-Agent LLM Debate', 'Inventory check + User confirm', 'ENSv2 Signal/PnL + HCS'],
  'oversized-hold': ['Blocky402 x402 Signal', '4-Agent LLM Debate', 'USER_WALLET executeWithTimeLock', 'ENSv2 Signal + HCS'],
  'rogue-block': ['Blocky402 x402 Signal', '4-Agent LLM Debate', 'Guardrail revert on Sepolia', 'ENSv2 Signal + HCS'],
};

const TRADE_LABEL: Record<TradeDecisionCode, string> = {
  EXECUTE: 'Executed',
  HOLD_CONSENSUS: 'Hold',
  HOLD_NO_INVENTORY: 'Halted · no inventory',
  ESCALATED_OVER_CAP: 'Escalated',
  ANALYSIS_ONLY: 'Analysis only',
  SKIPPED_BY_USER: 'Skipped by user',
};

function stanceTone(stance: 'BUY' | 'SELL' | 'HOLD'): Tone {
  if (stance === 'BUY') return 'up';
  if (stance === 'SELL') return 'down';
  return 'hold';
}

function roundHeadline(round: AutonomousRoundResult): { label: string; tone: Tone } {
  if (round.mode === 'oversized-hold') return { label: 'Timelock hold', tone: 'hold' };
  if (round.mode === 'rogue-block') return { label: 'Rejected', tone: 'down' };
  const code = round.trade.code;
  if (code === 'EXECUTE' && round.hederaSwap.pendingConfirmation && !round.hederaSwap.executed) {
    return { label: 'Confirm trade', tone: 'hold' };
  }
  const tone: Tone =
    code === 'EXECUTE' ? 'up' : code === 'ANALYSIS_ONLY' ? 'accent' : code === 'SKIPPED_BY_USER' ? 'neutral' : 'hold';
  return { label: TRADE_LABEL[code], tone };
}

function decisionTone(decision: string): Tone {
  if (decision.includes('EXECUTE')) return 'up';
  if (decision.includes('HOLD') || decision.includes('ESCALATED')) return 'hold';
  if (decision.includes('ANALYSIS')) return 'accent';
  if (decision.includes('BLOCK') || decision.includes('REJECT')) return 'down';
  return 'neutral';
}

function formatPrice(n: number): string {
  return n < 1 ? `$${n.toFixed(4)}` : formatUsd(n);
}

function formatSwapNumber(raw: string, decimals?: number): string {
  const numeric = Number.parseFloat(String(raw).trim());
  if (!Number.isFinite(numeric)) return String(raw);
  if (typeof decimals === 'number') return numeric.toFixed(decimals);
  return Number(numeric.toFixed(6)).toString();
}

/**
 * Turns a raw revert message (often hundreds of hex characters) into one
 * readable line plus, when the node returned one, the decoded revert reason.
 */
function summarizeError(raw: string): { headline: string; reason: string | null } {
  const shortHex = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;
  const first = raw.split('|')[0] ?? raw;
  let headline = first
    .replace(/\(\s*0x[0-9a-fA-F]{24,}\s*\)/g, '')
    .replace(/0x[0-9a-fA-F]{24,}/g, shortHex)
    .replace(/\s+/g, ' ')
    .trim();
  if (headline.length > 140) headline = `${headline.slice(0, 139)}…`;
  const match = raw.match(/error=([^|(]+)/i);
  const reason = match
    ? match[1]
        .replace(/^\S\s+(?=[A-Z])/, '') // drop a stray ABI length byte before the decoded string
        .trim()
    : null;
  return { headline: headline || 'Transaction failed', reason: reason && reason !== headline ? reason : null };
}

/** Failed receipt: readable summary, explicit "no receipt" note, raw error tucked away. */
function FailureDetail({ message }: { message: string }) {
  const { headline, reason } = summarizeError(message);
  // Only offer the raw text when it holds more than the summary already shows.
  const hasMoreDetail = message.trim() !== headline && message.trim() !== reason;
  return (
    <div className="space-y-2">
      <div className="rounded-xl bg-down/10 p-3 ring-1 ring-inset ring-down/25">
        <div className="text-[14px] font-medium leading-snug text-down-text">{reason ?? headline}</div>
        {reason && <div className="mt-1 text-[13px] leading-snug text-fg-2">{headline}</div>}
        <div className="mt-2 text-[13px] text-fg-3">No explorer receipt — this step did not settle.</div>
      </div>
      {hasMoreDetail && (
      <Disclosure label="Raw error">
        <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-3 font-mono text-[12.5px] leading-relaxed text-fg-2">
          {message}
        </pre>
      </Disclosure>
      )}
    </div>
  );
}

/** One node of the five-step on-chain receipt pipeline. */
function ReceiptStep({
  step,
  state,
  icon,
  title,
  index,
  last = false,
  children,
}: {
  step: number;
  state: 'ok' | 'skipped' | 'failed';
  icon: ReactNode;
  title: string;
  index: number;
  last?: boolean;
  children: ReactNode;
}) {
  const tone: Tone = state === 'ok' ? 'up' : state === 'skipped' ? 'hold' : 'down';
  const StatusIcon = state === 'ok' ? Check : state === 'skipped' ? Minus : X;
  return (
    <motion.li
      className="relative min-w-0"
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.6, delay: index * 0.1, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="flex items-center">
        <span
          className={cx(
            'relative z-10 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
            state === 'ok' && 'bg-up/15 ring-up/40',
            state === 'skipped' && 'bg-hold/15 ring-hold/40',
            state === 'failed' && 'bg-down/15 ring-down/40',
            TONE_TEXT[tone],
          )}
          role="img"
          aria-label={`Step ${step}: ${state}`}
        >
          <StatusIcon className="h-4 w-4" strokeWidth={2.5} />
        </span>
        {!last && (
          <motion.span
            aria-hidden
            className="hidden h-px flex-1 origin-left bg-gradient-to-r from-white/25 to-white/5 xl:block"
            initial={{ scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8, delay: 0.2 + index * 0.1, ease: [0.16, 1, 0.3, 1] }}
          />
        )}
      </div>
      <div className="mt-4 pr-4">
        <div className="flex items-center gap-1.5 text-[13.5px] text-fg-3">
          {icon}
          Step {step}
        </div>
        <div className="mt-1 text-[15.5px] font-semibold text-fg">{title}</div>
        <div className="mt-2 min-w-0 space-y-2 text-[14px] text-fg-2 [overflow-wrap:anywhere]">{children}</div>
      </div>
    </motion.li>
  );
}

export function TradingDesk({
  fleetSnapshot,
  treasury,
  onRefreshTreasury,
  onRefreshUserProfile,
  initialHederaState = null,
  riskWatch,
  onOpenEnsTab,
  onOpenBloxchainTab,
}: {
  fleetSnapshot: FleetSnapshot | null;
  treasury: BloxchainTreasuryState | null;
  onRefreshTreasury: () => Promise<void> | void;
  onRefreshUserProfile?: () => Promise<void> | void;
  initialHederaState?: HederaStateResponse | null;
  riskWatch: SharedRiskWatchState;
  onOpenEnsTab: () => void;
  onOpenBloxchainTab: () => void;
}) {
  const [hederaState, setHederaState] = useState<HederaStateResponse | null>(initialHederaState);
  const [loadingState, setLoadingState] = useState(!initialHederaState);
  const [stateError, setStateError] = useState<string | null>(null);

  const [selectedAsset, setSelectedAsset] = useState<HederaAssetSymbol>('HBAR');
  const [selectedMode, setSelectedMode] = useState<RoundScenarioMode>('normal');
  const [tradeAmountHbar, setTradeAmountHbar] = useState('0.10');
  const [vaultToken, setVaultToken] = useState<WhitelistedVaultSymbol>('MockUSDC');
  const [vaultAmount, setVaultAmount] = useState(getSepoliaVaultTokens().MockUSDC.defaultOversizedAmount);
  const [rogueTarget, setRogueTarget] = useState<RogueChoice>('mockdai');
  const instantCapHbar = FIXED_INSTANT_TRADE_CAP_HBAR;
  const vaultAutoHoldThreshold = DEFAULT_OWNER_POLICY.vaultAutoHoldThreshold;
  const timelock = formatTimelockFraming(treasury?.timeLockPeriodSec);

  const [runningRound, setRunningRound] = useState(false);
  const [roundError, setRoundError] = useState<string | null>(null);
  const [executingSwap, setExecutingSwap] = useState(false);
  const [swapExecError, setSwapExecError] = useState<string | null>(null);
  const [lastRound, setLastRound] = useState<AutonomousRoundResult | null>(null);
  const [replayingHcs, setReplayingHcs] = useState<MirrorHcsMessage | null>(null);
  const [evolution, setEvolution] = useState<{
    stage: 'idle' | 'pruning' | 'spawning' | 'done' | 'error';
    links: Array<{ label: string; url: string }>;
    spawnLabel?: string;
    error?: string;
  }>({ stage: 'idle', links: [] });
  const syncTimerRef = useRef<number | null>(null);
  const profileSyncTimerRef = useRef<number | null>(null);
  const debateSectionRef = useRef<HTMLElement | null>(null);
  const initialHederaLoadedRef = useRef(Boolean(initialHederaState));

  useEffect(() => {
    if (initialHederaState) {
      setHederaState((prev) => prev ?? initialHederaState);
      setLoadingState(false);
    }
  }, [initialHederaState]);

  /** Auto-evolution as two follow-up calls so each stays resilient and idempotent. */
  async function runEvolution(pruneLabel: string) {
    type EvolveStepResponse = {
      spawnLabel: string;
      pruned: {
        revokedUrl?: string | null;
        unregisterUrl?: string | null;
      } | null;
      spawned: {
        fullName: string;
        deployResolverUrl?: string | null;
        grantRolesUrl?: string | null;
        registerSubnameUrl?: string | null;
      } | null;
    };
    const post = async (step: 'prune' | 'spawn', spawnLabel?: string) => {
      const res = await fetch('/api/ens/evolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pruneLabel, step, spawnLabel }),
      });
      return readJsonResponse<EvolveStepResponse>(res, `Evolution ${step} failed`);
    };
    setEvolution({ stage: 'pruning', links: [] });
    try {
      const pruned = await post('prune');
      const links = [
        ...(pruned.pruned?.revokedUrl ? [{ label: `Revoke ${pruneLabel} EAC roles`, url: pruned.pruned.revokedUrl }] : []),
        ...(pruned.pruned?.unregisterUrl ? [{ label: `Unregister ${pruneLabel}`, url: pruned.pruned.unregisterUrl }] : []),
      ];
      setEvolution({ stage: 'spawning', links, spawnLabel: pruned.spawnLabel });
      const spawned = await post('spawn', pruned.spawnLabel);
      setEvolution({
        stage: 'done',
        spawnLabel: spawned.spawnLabel,
        links: [
          ...links,
          ...(spawned.spawned?.deployResolverUrl
            ? [{ label: `Deploy ${spawned.spawnLabel} resolver`, url: spawned.spawned.deployResolverUrl }]
            : []),
          ...(spawned.spawned?.grantRolesUrl
            ? [{ label: 'Grant scoped EAC roles', url: spawned.spawned.grantRolesUrl }]
            : []),
          ...(spawned.spawned?.registerSubnameUrl
            ? [{ label: `Register ${spawned.spawned.fullName}`, url: spawned.spawned.registerSubnameUrl }]
            : []),
        ],
      });
    } catch (err) {
      setEvolution((prev) => ({ ...prev, stage: 'error', error: err instanceof Error ? err.message : 'Evolution failed' }));
    }
  }

  const loadHederaState = useCallback(async () => {
    setLoadingState(true);
    setStateError(null);
    try {
      const res = await fetch('/api/hedera/state', { cache: 'no-store' });
      const data = await readJsonResponse<HederaStateResponse>(res, 'Failed to load Hedera testnet state');
      setHederaState((prev) => {
        const incoming = data;
        if (!prev?.recentHcsDecisions.length) return incoming;
        const incomingSeqs = new Set(incoming.recentHcsDecisions.map((m) => m.sequenceNumber));
        const pendingLocal = prev.recentHcsDecisions.filter(
          (m) => !incomingSeqs.has(m.sequenceNumber),
        );
        if (pendingLocal.length === 0) return incoming;
        return {
          ...incoming,
          recentHcsDecisions: [...pendingLocal, ...incoming.recentHcsDecisions].slice(0, 8),
        };
      });
    } catch (err) {
      setStateError(err instanceof Error ? err.message : 'Failed to load Hedera state');
    } finally {
      setLoadingState(false);
    }
  }, []);

  useEffect(() => {
    if (!initialHederaLoadedRef.current) {
      initialHederaLoadedRef.current = true;
      void loadHederaState();
    }
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      if (profileSyncTimerRef.current !== null) {
        window.clearTimeout(profileSyncTimerRef.current);
      }
    };
  }, [loadHederaState]);

  function triggerProfileAndHederaSync(includeImmediateHedera = false) {
    if (includeImmediateHedera) {
      void loadHederaState();
    }
    void onRefreshUserProfile?.();

    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      void loadHederaState();
    }, 4000);

    if (profileSyncTimerRef.current !== null) {
      window.clearTimeout(profileSyncTimerRef.current);
    }
    profileSyncTimerRef.current = window.setTimeout(() => {
      void onRefreshUserProfile?.();
    }, 4000);
  }

  async function handleRunAutonomousRound() {
    setRunningRound(true);
    setRoundError(null);
    setSwapExecError(null);
    setReplayingHcs(null);
    try {
      const res = await fetch('/api/agents/run-round', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          selectedMode === 'oversized-hold'
            ? { mode: selectedMode, vaultToken, vaultAmount }
            : selectedMode === 'rogue-block'
              ? { mode: selectedMode, asset: selectedAsset, rogueTarget }
              : analysisOnly
                ? { mode: selectedMode, asset: selectedAsset, executeSwap: false }
                : {
                    mode: selectedMode,
                    asset: selectedAsset,
                    amountHbar: Number(tradeAmountHbar),
                    executeSwap: false,
                  },
        ),
      });
      const round = await readJsonResponse<AutonomousRoundResult>(res, 'Autonomous round failed');
      setLastRound(round);
      setEvolution({ stage: 'idle', links: [] });
      if (round.mode === 'oversized-hold') void onRefreshTreasury();
      if (round.pruneDecision) void runEvolution(round.pruneDecision.label);

      // Optimistically prepend newly submitted HCS audit record before Mirror Node finishes indexing
      if (round.hcsAudit.published && round.hcsAudit.result) {
        const hcs = round.hcsAudit.result;
        let parsedJson: Record<string, unknown> | null = null;
        try {
          parsedJson = JSON.parse(hcs.payloadJson) as Record<string, unknown>;
        } catch {
          parsedJson = {
            r: round.roundId,
            a: round.asset,
            p: round.intelligence.prices[round.asset].priceUsd,
            d: `${round.mode}:${round.consensus.direction}`,
            pl: round.trade.code,
          };
        }

        const seqNum = Number(hcs.sequenceNumber) || Date.now();
        const immediateEntry: MirrorHcsMessage = {
          sequenceNumber: seqNum,
          consensusTimestamp: `${Math.floor(Date.now() / 1000)}.000000000`,
          topicId: hcs.topicId,
          rawBase64: '',
          decodedText: hcs.payloadJson,
          parsedJson,
        };

        setHederaState((prev) => {
          if (!prev) return prev;
          const remaining = prev.recentHcsDecisions.filter(
            (m) => m.sequenceNumber !== seqNum,
          );
          return {
            ...prev,
            intelligence: round.intelligence,
            poolQuote: round.poolQuote ?? prev.poolQuote,
            recentHcsDecisions: [immediateEntry, ...remaining].slice(0, 8),
          };
        });
      }

      triggerProfileAndHederaSync(false);
    } catch (err) {
      setRoundError(err instanceof Error ? err.message : 'Autonomous round failed');
    } finally {
      setRunningRound(false);
    }
  }

  async function handleConfirmExecuteSwap() {
    if (
      !lastRound ||
      !lastRound.trade.tokenIn ||
      !lastRound.trade.tokenOut ||
      !lastRound.trade.amountIn
    ) {
      return;
    }
    const targetRoundId = lastRound.roundId;
    setExecutingSwap(true);
    setSwapExecError(null);
    try {
      const res = await fetch('/api/agents/execute-trade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roundId: targetRoundId,
          tokenIn: lastRound.trade.tokenIn,
          tokenOut: lastRound.trade.tokenOut,
          amountIn: lastRound.trade.amountIn,
          amountHbar: lastRound.requestedAmountHbar ?? lastRound.consensus.notionalHbar,
        }),
      });
      const data = await readJsonResponse<{
        executed?: boolean;
        result?: AutonomousRoundResult['hederaSwap']['result'];
        error?: string;
      }>(res, 'SaucerSwap execution failed');
      if (!data.executed || !data.result) {
        throw new Error(data.error || 'SaucerSwap execution failed');
      }
      setLastRound((prev) =>
        prev && prev.roundId === targetRoundId
          ? {
              ...prev,
              hederaSwap: {
                executed: true,
                pendingConfirmation: false,
                result: data.result,
              },
            }
          : prev,
      );
      triggerProfileAndHederaSync(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SaucerSwap execution failed';
      setSwapExecError(msg);
    } finally {
      setExecutingSwap(false);
    }
  }

  function handleSkipSwap() {
    setSwapExecError(null);
    setLastRound((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        trade: {
          ...prev.trade,
          code: 'SKIPPED_BY_USER',
          reason: `User skipped SaucerSwap V1 ${prev.consensus.direction} execution after AI consensus on ${prev.asset}. No swap sent.`,
        },
        hederaSwap: {
          executed: false,
          pendingConfirmation: false,
        },
      };
    });
  }

  function handleReplayHcs(msg: MirrorHcsMessage) {
    setReplayingHcs(msg);
    window.requestAnimationFrame(() => {
      debateSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const replay = replayingHcs
    ? parseHcsReplayMessage(replayingHcs, hederaState?.hcsTopicId ?? undefined)
    : null;

  const activeIntel = lastRound?.intelligence ?? hederaState?.intelligence ?? null;
  const activePool = lastRound?.poolQuote ?? hederaState?.poolQuote ?? null;
  const ensAgents = fleetSnapshot?.agents ?? [];
  const verifiedEnsip25Count = ensAgents.filter((a) => a.ensip25?.verified).length;
  const headlines = activeIntel?.headlines.slice(0, 3) ?? [];

  const quote = activeIntel ? activeIntel.prices[selectedAsset] : null;
  const otherAssets = ASSETS.filter((a) => a !== selectedAsset);
  const analysisOnly = Boolean(HEDERA_ASSETS[selectedAsset].analysisOnly);
  const tradeAmountNum = Number(tradeAmountHbar);
  const tradeAmountInvalid =
    !Number.isFinite(tradeAmountNum) || tradeAmountNum < MIN_INSTANT_TRADE_HBAR;
  const tradeAmountOverCap = !tradeAmountInvalid && tradeAmountNum > instantCapHbar + 1e-9;
  const vaultBalance = treasury?.vaultBalances.find((b) => b.symbol === vaultToken)?.balance;
  const vaultAmountNum = Number(vaultAmount);
  const vaultAmountInvalid =
    !Number.isFinite(vaultAmountNum) || vaultAmountNum < vaultAutoHoldThreshold;
  const runLabel =
    selectedMode === 'oversized-hold'
      ? `Queue hold · ${vaultAmount} ${vaultToken}`
      : selectedMode === 'rogue-block'
        ? `Prove reject · ${rogueTarget === 'mockdai' ? 'MockDAI' : rogueTarget}`
        : `Run live round · ${selectedAsset}`;

  const voteParts: SegmentPart[] = lastRound
    ? (['BUY', 'HOLD', 'SELL'] as const).map((stance) => ({
        key: stance,
        label: stance === 'BUY' ? 'Buy' : stance === 'HOLD' ? 'Hold' : 'Sell',
        value: lastRound.votes.filter((v) => v.stance === stance).length,
        tone: stanceTone(stance),
      }))
    : [];

  const confidenceRows: MeterRow[] = lastRound
    ? lastRound.votes.map((v) => ({
        key: v.agent,
        label: (
          <span className="flex items-center gap-2.5">
            <AgentAvatar kind={ROLE_IDENTITY[v.agent].shape} size="sm" />
            <span>{v.label}</span>
          </span>
        ),
        sublabel: `${v.stance} · ${v.proposedAmountHbar} HBAR`,
        value: v.confidence,
        max: 100,
        display: `${v.confidence}%`,
        tone: stanceTone(v.stance),
      }))
    : [];

  const replayVoteParts: SegmentPart[] = replay
    ? (['BUY', 'HOLD', 'SELL'] as const).map((stance) => ({
        key: stance,
        label: stance === 'BUY' ? 'Buy' : stance === 'HOLD' ? 'Hold' : 'Sell',
        value: replay.votes.filter((v) => v.stance === stance).length,
        tone: stanceTone(stance),
      }))
    : [];

  const replayConfidenceRows: MeterRow[] = replay
    ? replay.votes.map((v, idx) => ({
        key: `${v.label}-${idx}`,
        label: (
          <span className="flex items-center gap-2.5">
            <AgentAvatar kind={v.agent ? ROLE_IDENTITY[v.agent].shape : 'circle'} size="sm" />
            <span>{v.label}</span>
          </span>
        ),
        sublabel: v.proposedAmountHbar !== undefined ? `${v.stance} · ${v.proposedAmountHbar} HBAR` : v.stance,
        value: v.confidence,
        max: 100,
        display: `${v.confidence}%`,
        tone: stanceTone(v.stance),
      }))
    : [];

  const walletAccounts = (['user', ...AGENT_ROLES] as const).map((role) => ({
    role,
    acct: hederaState?.accounts.find((a) => a.roleKey === role),
  }));
  const maxHbar = Math.max(1, ...walletAccounts.map((w) => toNumber(w.acct?.hbarBalance)));
  const walletRows: MeterRow[] = walletAccounts.map(({ role, acct }) => ({
    key: role,
    label: (
      <span className="flex items-center gap-2.5">
        <AgentAvatar kind={roleIdentity(role).shape} size="sm" />
        <span className={role === 'user' ? 'font-mono' : 'capitalize'}>{role === 'user' ? 'USER_WALLET' : role}</span>
      </span>
    ),
    sublabel: (
      <span className="font-mono">
        {acct?.accountId ?? 'Unfunded'}
        {acct && toNumber(acct.sauceBalance) > 0 ? ` · ${toNumber(acct.sauceBalance).toFixed(4)} SAUCE` : ''}
      </span>
    ),
    value: toNumber(acct?.hbarBalance),
    max: maxHbar,
    display: acct ? `${toNumber(acct.hbarBalance).toFixed(2)} ℏ` : '0 ℏ',
    tone: 'neutral',
  }));

  return (
    <div className="space-y-12">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="space-y-5">
        <SectionTitle
          size="lg"
          eyebrow="DarwinDesk · Tri-protocol autonomous desk"
          title="Live Autonomous Trading Desk"
          description="USER_WALLET buys live market intelligence via Blocky402 x402 on Hedera testnet, four ENSv2 agents debate it, honest trades settle on SaucerSwap, oversized and rogue requests hit Sepolia Bloxchain guardrails, agents publish signal & PnL to ENSv2, and every round is anchored to HCS."
          actions={
            <>
              <Button
                onClick={() => void loadHederaState()}
                disabled={loadingState}
                busy={loadingState}
                icon={<RefreshCw className="h-4 w-4" />}
              >
                Refresh desk
              </Button>
              {hederaState?.hcsTopicId && hederaState.hcsTopicUrl && (
                <ExtLink href={hederaState.hcsTopicUrl} className="px-2">
                  HCS Topic {hederaState.hcsTopicId}
                </ExtLink>
              )}
            </>
          }
        />
        <div className="flex flex-wrap gap-2">
          <Pill tone="neutral" dot>
            <Layers className="h-3 w-3" />
            ENSv2 Sepolia · {ensAgents.length} agents · {verifiedEnsip25Count} ENSIP-25
          </Pill>
          <Pill tone="neutral" dot>
            <ShieldCheck className="h-3 w-3" />
            Bloxchain BasicAccount PolicyGuard
          </Pill>
          <Pill tone="neutral" dot>
            <Zap className="h-3 w-3" />
            Hedera Testnet · SaucerSwap + Blocky402 + HCS
          </Pill>
        </div>
      </div>

      {stateError && <Notice tone="down" title="Hedera state error">{stateError}</Notice>}

      {/* Setup Banner if Hedera accounts or HCS topic are not yet bootstrapped */}
      {!loadingState && hederaState && !hederaState.bootstrapped && (
        <Notice
          tone="hold"
          icon={<AlertTriangle className="h-4 w-4" />}
          title="Hedera Testnet bootstrap required before running live swaps & HCS rounds"
        >
          Fund <Code>DESK_OWNER</Code> (EVM alias) at{' '}
          <a
            href="https://portal.hedera.com/faucet"
            target="_blank"
            rel="noreferrer"
            className="text-accent underline underline-offset-2"
          >
            portal.hedera.com/faucet
          </a>{' '}
          (or set <Code>HEDERA_OPERATOR_ID</Code> &amp; <Code>HEDERA_OPERATOR_KEY</Code>), then run{' '}
          <Code>pnpm hedera:bootstrap</Code> and add the printed <Code>HEDERA_HCS_TOPIC_ID</Code> to{' '}
          <Code>.env</Code>.
        </Notice>
      )}

      {/* ── Market ─────────────────────────────────────────────────────── */}
      <Reveal>
        <Card className="overflow-hidden">
          <div className="grid lg:grid-cols-[1.55fr_1fr]">
            <div className="p-6 sm:p-9">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-[14.5px] text-fg-2">
                  <span className="relative inline-flex h-2 w-2">
                    <span className="absolute inset-0 animate-ping rounded-full bg-up opacity-60" />
                    <span className="relative h-2 w-2 rounded-full bg-up" />
                  </span>
                  Live spot feed
                </div>
                <Segmented
                  ariaLabel="Target asset"
                  layoutId="asset-pick"
                  size="sm"
                  value={selectedAsset}
                  onChange={setSelectedAsset}
                  options={ASSETS.map((a) => ({ value: a, label: a }))}
                />
              </div>

              <div className="mt-8">
                {quote ? (
                  <HeroFigure
                    label={`${selectedAsset} / USD · target asset for the next round`}
                    value={<AnimatedNumber key={selectedAsset} value={quote.priceUsd} format={formatPrice} />}
                    delta={<Delta value={quote.change24hPct} size="md" />}
                    caption="24h change · CoinGecko / Binance"
                  />
                ) : (
                  <div className="space-y-4" aria-label="Fetching CoinGecko / Binance ticker...">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-16 w-72" />
                    <p className="text-[14px] text-fg-3">Fetching CoinGecko / Binance ticker...</p>
                  </div>
                )}
              </div>

              {analysisOnly && selectedMode === 'normal' && (
                <Notice tone="hold" className="mt-6" icon={<AlertTriangle className="h-4 w-4" />}>
                  {ANALYSIS_ONLY_NOTICE}
                </Notice>
              )}

              {activeIntel && (
                <div className="mt-8 grid grid-cols-2 gap-3">
                  {otherAssets.map((sym) => {
                    const q = activeIntel.prices[sym];
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => setSelectedAsset(sym)}
                        className="group/asset rounded-2xl bg-white/[0.025] p-4 text-left ring-1 ring-inset ring-white/[0.05] transition-colors hover:bg-white/[0.05]"
                      >
                        <div className="flex items-center justify-between text-[14px] text-fg-2">
                          {sym}
                          <Delta value={q.change24hPct} />
                        </div>
                        <div className="mt-1.5 text-[22px] font-semibold tracking-[-0.025em] text-fg">
                          {formatPrice(q.priceUsd)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-px border-t border-white/[0.06] bg-white/[0.06] lg:border-l lg:border-t-0">
              <div className="bg-surface p-6">
                <StatTile
                  icon={<Gauge className="h-3.5 w-3.5" />}
                  label="Market regime"
                  value={activeIntel ? activeIntel.sentiment.charAt(0) + activeIntel.sentiment.slice(1).toLowerCase() : '—'}
                  footer="Derived from 24h moves & headlines"
                />
              </div>
              <div className="bg-surface p-6">
                <StatTile
                  icon={<Waves className="h-3.5 w-3.5" />}
                  label="Realized volatility"
                  value={
                    activeIntel ? (
                      <AnimatedNumber value={activeIntel.realizedVolatilityPct} format={(n) => n.toFixed(2)} />
                    ) : (
                      '—'
                    )
                  }
                  unit={activeIntel ? '%' : undefined}
                  footer="Vol estimate feeding the risk agent"
                />
              </div>
              <div className="bg-surface p-6">
                <StatTile
                  icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                  label="SaucerSwap V1 · 0.1 HBAR buys"
                  value={activePool ? Number(activePool.expectedOutSauce).toFixed(4) : '—'}
                  unit={activePool ? 'SAUCE' : undefined}
                  footer={
                    <span className="font-mono">
                      Router {hederaState?.routerId ?? '0.0.19264'} · Token {hederaState?.sauceTokenId ?? '0.0.1183558'}
                    </span>
                  }
                />
              </div>
              <div className="bg-surface p-6">
                <StatTile
                  icon={<Coins className="h-3.5 w-3.5" />}
                  label="Blocky402 x402 · price per signal"
                  value="0.001"
                  unit="HBAR"
                  footer={
                    <span className="font-mono">
                      {hederaState?.blockyFeePayer ? `Fee payer ${hederaState.blockyFeePayer}` : 'hedera:testnet ready'}
                    </span>
                  }
                />
              </div>
            </div>
          </div>

          {headlines.length > 0 && (
            <div className="border-t border-white/[0.06] px-6 py-5 sm:px-9">
              <div className="mb-3 flex items-center gap-1.5 text-[13.5px] text-fg-3">
                <Newspaper className="h-3.5 w-3.5" /> RSS catalysts
              </div>
              <ul className="grid gap-x-6 gap-y-2 md:grid-cols-3">
                {headlines.map((headline, idx) => (
                  <li key={`${headline.source}-${idx}`} className="min-w-0">
                    <a
                      href={headline.link || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="group/news block rounded-xl p-2 -m-2 transition-colors hover:bg-white/[0.03]"
                    >
                      <span className="text-[13px] font-medium text-fg-3">{headline.source}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[14.5px] leading-snug text-fg-2 transition-colors group-hover/news:text-fg">
                        {headline.title}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </Reveal>

      {/* ── Round composer ─────────────────────────────────────────────── */}
      <Reveal>
        <Card>
          <div className="grid lg:grid-cols-[1.1fr_1fr_0.85fr]">
            {/* Round inputs (driven by the selected scenario) */}
            <div className="p-6 sm:p-8">
              {selectedMode === 'normal' && (
                <>
                  <h3 className="text-[16px] font-semibold text-fg">Market</h3>
                  <p className="mt-1 text-[14px] text-fg-3">USER_WALLET trades live on SaucerSwap V1</p>
                  <Segmented
                    ariaLabel="Round asset"
                    layoutId="round-asset"
                    size="sm"
                    className="mt-5"
                    value={selectedAsset}
                    onChange={setSelectedAsset}
                    options={ASSETS.map((a) => ({ value: a, label: a }))}
                  />
                  {analysisOnly ? (
                    <Notice tone="hold" className="mt-4" icon={<AlertTriangle className="h-4 w-4" />}>
                      {ANALYSIS_ONLY_NOTICE}
                    </Notice>
                  ) : (
                    <>
                      <div className="mt-5">
                        <label htmlFor="trade-amount-hbar" className="block text-[13.5px] font-medium text-fg-2">
                          Trade amount (HBAR notional)
                        </label>
                        <div className="relative mt-1.5">
                          <TextInput
                            id="trade-amount-hbar"
                            type="number"
                            inputMode="decimal"
                            min={MIN_INSTANT_TRADE_HBAR}
                            step="0.01"
                            value={tradeAmountHbar}
                            onChange={(e) => setTradeAmountHbar(e.target.value)}
                            aria-invalid={tradeAmountInvalid}
                            className="pr-16 font-mono"
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center font-mono text-[12.5px] text-fg-3">
                            HBAR
                          </span>
                        </div>
                        <p className="mt-2 text-[12.5px] leading-relaxed text-fg-3">
                          Min: {MIN_INSTANT_TRADE_HBAR.toFixed(2)} HBAR · Max Instant Trade: {instantCapHbar.toFixed(2)}{' '}
                          HBAR · &gt; {instantCapHbar.toFixed(2)} HBAR escalates to Bloxchain Vault Hold
                        </p>
                        {tradeAmountInvalid && (
                          <div className={cx('mt-1.5 text-[13px]', TONE_TEXT.down)}>
                            Enter at least {MIN_INSTANT_TRADE_HBAR.toFixed(2)} HBAR.
                          </div>
                        )}
                        {tradeAmountOverCap && (
                          <div className={cx('mt-1.5 text-[13px]', TONE_TEXT.hold)}>
                            Above {instantCapHbar.toFixed(2)} HBAR — round will escalate as ESCALATED_OVER_CAP.
                          </div>
                        )}
                      </div>
                      <div className="mt-3 text-[13.5px] leading-relaxed text-fg-2">
                        BUY spends <span className="font-mono">{HEDERA_ASSETS[selectedAsset].quoteSymbol}</span>, SELL
                        spends <span className="font-mono">{selectedAsset}</span>. No inventory → the round halts with{' '}
                        <span className="font-mono">HOLD_NO_INVENTORY</span>.
                      </div>
                    </>
                  )}
                </>
              )}

              {selectedMode === 'oversized-hold' && (
                <>
                  <h3 className="text-[16px] font-semibold text-fg">Vault token</h3>
                  <p className="mt-1 text-[14px] text-fg-3">Sepolia Bloxchain BasicAccount · no swap</p>
                  <Segmented
                    ariaLabel="Vault token"
                    layoutId="vault-token"
                    size="sm"
                    className="mt-5"
                    value={vaultToken}
                    onChange={(t) => {
                      setVaultToken(t);
                      setVaultAmount(getSepoliaVaultTokens()[t].defaultOversizedAmount);
                    }}
                    options={VAULT_TOKENS.map((t) => ({ value: t, label: t }))}
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Pill tone="neutral">
                      Vault balance · {vaultBalance !== undefined ? `${Number(vaultBalance).toLocaleString('en-US', { maximumFractionDigits: 6 })} ${vaultToken}` : '…'}
                    </Pill>
                    <Pill tone={timelock.isShortDemo ? 'hold' : 'neutral'} className="font-mono text-[11px]">
                      {timelock.badgeText}
                    </Pill>
                  </div>
                  <label htmlFor="vault-amount" className="mt-5 block text-[13.5px] text-fg-2">
                    Amount (≥ {vaultAutoHoldThreshold} auto-holds for {timelock.durationLabel})
                  </label>
                  <TextInput
                    id="vault-amount"
                    inputMode="decimal"
                    className="mt-1.5"
                    value={vaultAmount}
                    onChange={(e) => setVaultAmount(e.target.value)}
                    aria-invalid={vaultAmountInvalid}
                  />
                  <p className="mt-3 text-[12.5px] leading-relaxed text-fg-3">
                    {timelock.subtitle}
                  </p>
                  {vaultAmountInvalid && (
                    <div className="mt-1.5 text-[13px] text-down-text">
                      Enter at least {vaultAutoHoldThreshold}; smaller transfers use the Tab 3 allowed meta-tx.
                    </div>
                  )}
                </>
              )}

              {selectedMode === 'rogue-block' && (
                <>
                  <h3 className="text-[16px] font-semibold text-fg">Rogue attempt</h3>
                  <p className="mt-1 text-[14px] text-fg-3">Broadcast live on Sepolia, logged to HCS</p>
                  <div role="radiogroup" aria-label="Rogue attempt" className="mt-5 space-y-2">
                    {(['mockdai', ...ROGUE_CALLERS] as RogueChoice[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={rogueTarget === t}
                        onClick={() => setRogueTarget(t)}
                        className={cx(
                          'w-full rounded-2xl p-3.5 text-left ring-1 ring-inset transition-colors',
                          rogueTarget === t ? 'bg-white/[0.07] ring-white/30' : 'bg-white/[0.02] ring-white/[0.06] hover:bg-white/[0.05]',
                        )}
                      >
                        <span className="block text-[14.5px] font-medium text-fg">
                          {t === 'mockdai' ? 'USER_WALLET → MockDAI' : `${t}.darwindesk.eth → MockUSDC`}
                        </span>
                        <span className="mt-0.5 block font-mono text-[12.5px] text-fg-3">
                          {t === 'mockdai' ? 'TargetNotWhitelisted' : 'NoPermission (zero Bloxchain roles)'}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Scenario */}
            <div className="border-t border-white/[0.06] p-6 sm:p-8 lg:border-l lg:border-t-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[16px] font-semibold text-fg">Execution &amp; guardrail scenario</h3>
                <Pill tone="neutral" className="font-mono text-[11.5px]">USER · USER_WALLET</Pill>
              </div>
              <p className="mt-1 text-[14px] text-fg-3">The policy decides — this picks what to test</p>
              <div role="radiogroup" aria-label="Execution scenario" className="mt-5 space-y-2.5">
                {SCENARIO_OPTIONS.map((opt, idx) => {
                  const active = selectedMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelectedMode(opt.id)}
                      className={cx(
                        'flex w-full items-start gap-3.5 rounded-2xl p-4 text-left ring-1 ring-inset transition-[background-color,box-shadow] duration-300',
                        active ? 'bg-white/[0.07] ring-white/30' : 'bg-white/[0.02] ring-white/[0.06] hover:bg-white/[0.05]',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cx(
                          'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
                          active ? 'ring-white/60' : 'ring-white/20',
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="scenario-dot"
                            className={cx('h-2 w-2 rounded-full', TONE_BG[opt.tone])}
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center justify-between gap-2 text-[15px] font-medium text-fg">
                          <span>Scenario {idx + 1} · {opt.label}</span>
                          <span className="rounded-full bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] font-medium text-fg-2 ring-1 ring-inset ring-white/10">
                            USER · USER_WALLET
                          </span>
                        </span>
                        <span className="mt-1 block text-[13.5px] leading-relaxed text-fg-3">{opt.subtitle}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Run */}
            <div className="flex flex-col border-t border-white/[0.06] bg-white/[0.015] p-6 sm:p-8 lg:border-l lg:border-t-0">
              <h3 className="text-[16px] font-semibold text-fg">End-to-end pipeline</h3>
              <ol className="mt-5 space-y-3.5">
                {PIPELINE_BY_MODE[selectedMode].map((label, i) => (
                  <li key={label} className="flex items-center gap-3 text-[14.5px] text-fg-2">
                    <span
                      className={cx(
                        'tnum inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12.5px] font-medium ring-1 ring-inset transition-colors',
                        runningRound ? 'animate-pulse-soft bg-accent/15 text-accent ring-accent/40' : 'text-fg-3 ring-white/15',
                      )}
                      style={runningRound ? { animationDelay: `${i * 300}ms` } : undefined}
                    >
                      {i + 1}
                    </span>
                    {label}
                  </li>
                ))}
              </ol>

              <div className="mt-auto pt-8">
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  onClick={() => void handleRunAutonomousRound()}
                  disabled={
                    runningRound ||
                    (selectedMode === 'oversized-hold' && vaultAmountInvalid) ||
                    (selectedMode === 'normal' && !analysisOnly && tradeAmountInvalid)
                  }
                  busy={runningRound}
                  icon={<Play className="h-4 w-4 fill-current" />}
                >
                  {runningRound ? 'Executing round…' : runLabel}
                </Button>
                <div className="mt-3 flex flex-wrap justify-center gap-1">
                  <Button variant="ghost" size="sm" onClick={onOpenBloxchainTab} icon={<ShieldCheck className="h-3.5 w-3.5" />}>
                    Inspect guardrails
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onOpenEnsTab} icon={<Flame className="h-3.5 w-3.5" />}>
                    Prune worst agent & spawn v2
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {roundError && (
            <div className="border-t border-white/[0.06] p-5">
              <Notice tone="down" title="Round execution error">
                {roundError}
              </Notice>
            </div>
          )}
        </Card>
      </Reveal>

      {/* ── Consensus ──────────────────────────────────────────────────── */}
      <section ref={debateSectionRef} className="scroll-mt-24 space-y-6">
        <SectionTitle
          eyebrow={replay ? 'Historical HCS replay' : 'Four strategies · one verdict'}
          title="Agent debate"
          actions={
            replay ? (
              <Pill tone="accent">
                <History className="h-3 w-3" /> Read-only audit · Seq #{replay.sequenceNumber}
              </Pill>
            ) : (
              lastRound && (
                <Pill tone="neutral">
                  <Sparkles className="h-3 w-3" /> LLM: {lastRound.llmProvider}
                </Pill>
              )
            )
          }
        />

        {replay ? (
          <>
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-accent/[0.08] px-4 py-3.5 ring-1 ring-inset ring-accent/30"
            >
              <div className="flex min-w-0 items-start gap-3">
                <History className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <div className="min-w-0">
                  <div className="text-[14.5px] font-semibold text-fg">
                    Replaying HCS Seq #{replay.sequenceNumber} · On-Chain Audit Record (Read-Only)
                  </div>
                  <div className="mt-0.5 text-[13px] text-fg-2">
                    Topic <Code>{replay.topicId}</Code> · Consensus{' '}
                    <span className="font-mono">{formatConsensusTime(replay.consensusTimestamp)}</span>
                    {replay.pruneLabel && (
                      <>
                        {' '}
                        · Prune flag <Code>{replay.pruneLabel}</Code>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setReplayingHcs(null)}
                icon={<ArrowLeft className="h-3.5 w-3.5" />}
              >
                Back to Live Round
              </Button>
            </div>

            <motion.div
              key={`replay-${replay.sequenceNumber}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            >
              <Card className="grid lg:grid-cols-[1fr_1.35fr]">
                <div className="p-6 sm:p-9">
                  <div className="text-[14.5px] text-fg-2">
                    Seq #{replay.sequenceNumber} · {replay.asset} · {replay.roundId}
                  </div>
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92, filter: 'blur(8px)' }}
                    animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                    transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                    className={cx(
                      'mt-3 origin-left text-[2.5rem] font-semibold leading-none tracking-[-0.04em] sm:text-[3.25rem]',
                      TONE_TEXT[decisionTone(replay.decisionCode)],
                    )}
                  >
                    {replay.decisionCode}
                  </motion.div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[13px] text-fg-3">
                    <span>mode: {replay.mode}</span>
                    {replay.verdictRaw !== replay.decisionCode && <span>· {replay.verdictRaw}</span>}
                  </div>

                  <div className="mt-8 grid grid-cols-2 gap-6 border-t border-white/[0.06] pt-6 sm:grid-cols-3">
                    <StatTile
                      label="Direction"
                      value={
                        <span className={TONE_TEXT[stanceTone(replay.direction)]}>{replay.direction}</span>
                      }
                    />
                    <StatTile
                      label="Recorded price"
                      value={replay.priceUsd !== undefined ? formatPrice(replay.priceUsd) : '—'}
                      unit={
                        replay.change24hPct !== undefined
                          ? `${replay.change24hPct >= 0 ? '+' : ''}${replay.change24hPct}%`
                          : undefined
                      }
                    />
                    {replay.avgNotionalHbar !== undefined && (
                      <StatTile
                        label="Avg proposed"
                        value={replay.avgNotionalHbar.toLocaleString('en-US', { maximumFractionDigits: 3 })}
                        unit="HBAR"
                      />
                    )}
                  </div>

                  {(!replay.isCompactPayload || replay.votes.length === 0) && (
                    <p className="mt-5 text-[13.5px] leading-relaxed text-fg-2">
                      This earlier HCS message stores a minimal audit payload without per-agent conviction rows.
                    </p>
                  )}

                  <div className="mt-6 flex flex-wrap gap-x-4 gap-y-2 border-t border-white/[0.06] pt-4">
                    {replay.consensusTimestamp && (
                      <ExtLink href={hashscanTxUrl(replay.consensusTimestamp)} className="text-[13.5px]">
                        HashScan HCS proof
                      </ExtLink>
                    )}
                    {replay.topicId && (
                      <ExtLink href={hashscanTopicUrl(replay.topicId)} className="text-[13.5px]">
                        Topic {replay.topicId}
                      </ExtLink>
                    )}
                    {replay.x402Tx && (
                      <ExtLink href={hashscanTxUrl(replay.x402Tx)} className="text-[13.5px]">
                        x402 proof
                      </ExtLink>
                    )}
                    {replay.swapTx && replay.swapTx.startsWith('0x') && (
                      <ExtLink href={hashscanTxUrl(replay.swapTx)} className="text-[13.5px]">
                        SaucerSwap tx
                      </ExtLink>
                    )}
                    {replay.bloxTx && replay.bloxTx.startsWith('0x') && (
                      <ExtLink href={sepoliaTxUrl(replay.bloxTx)} className="text-[13.5px]">
                        Bloxchain tx
                      </ExtLink>
                    )}
                    {replay.ensTx && replay.ensTx.startsWith('0x') && (
                      <ExtLink href={sepoliaTxUrl(replay.ensTx)} className="text-[13.5px]">
                        ENSv2 tx
                      </ExtLink>
                    )}
                  </div>

                  <Disclosure
                    label={`Verified On-Chain JSON · Seq #${replay.sequenceNumber}`}
                    className="mt-5"
                  >
                    <pre className="max-h-64 overflow-auto rounded-xl bg-black/30 p-3 font-mono text-[12px] leading-relaxed text-fg-2 ring-1 ring-inset ring-white/[0.06]">
                      {replay.prettyJson}
                    </pre>
                  </Disclosure>
                </div>

                <div className="border-t border-white/[0.06] p-6 sm:p-9 lg:border-l lg:border-t-0">
                  <div className="text-[14.5px] font-medium text-fg">Vote split (on-chain audit)</div>
                  {replay.votes.length > 0 ? (
                    <>
                      <SegmentedBar parts={replayVoteParts} className="mt-3" unitLabel=" votes" />
                      <div className="mt-8 text-[14.5px] font-medium text-fg">Conviction by agent</div>
                      <p className="mb-4 mt-0.5 text-[13.5px] text-fg-3">
                        Replayed from Mirror Node · Bar = confidence · colour = stance
                      </p>
                      <MeterList rows={replayConfidenceRows} />
                    </>
                  ) : (
                    <div className="mt-4 rounded-2xl border border-dashed border-white/10 p-6 text-[14px] text-fg-3">
                      No compact vote breakdown was recorded inside HCS Seq #{replay.sequenceNumber}. Expand{' '}
                      <span className="text-fg">Verified On-Chain JSON</span> on the left to inspect the raw payload.
                    </div>
                  )}
                </div>
              </Card>
            </motion.div>
          </>
        ) : lastRound ? (
          <motion.div
            key={lastRound.roundId}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          >
            <Card className="grid lg:grid-cols-[1fr_1.35fr]">
              <div className="p-6 sm:p-9">
                <div className="text-[14.5px] text-fg-2">
                  Round {lastRound.roundNumber} · {lastRound.asset} · {lastRound.roundId}
                </div>
                <motion.div
                  initial={{ opacity: 0, scale: 0.92, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                  transition={{ duration: 0.7, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                  className={cx(
                    'mt-3 origin-left text-[3rem] font-semibold leading-none tracking-[-0.045em] sm:text-[3.75rem]',
                    TONE_TEXT[roundHeadline(lastRound).tone],
                  )}
                >
                  {roundHeadline(lastRound).label}
                </motion.div>
                <div className="mt-3 font-mono text-[13.5px] text-fg-3">{lastRound.trade.code}</div>

                <div className="mt-8 grid grid-cols-2 gap-6 border-t border-white/[0.06] pt-6">
                  <StatTile
                    label="Direction"
                    value={
                      <span className={TONE_TEXT[stanceTone(lastRound.consensus.direction)]}>
                        {lastRound.consensus.direction}
                      </span>
                    }
                  />
                  <StatTile
                    label={lastRound.requestedAmountHbar !== undefined ? 'Trade size' : 'Consensus size'}
                    value={
                      <AnimatedNumber
                        value={lastRound.requestedAmountHbar ?? lastRound.consensus.notionalHbar}
                        format={(n) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })}
                      />
                    }
                    unit="HBAR"
                  />
                </div>
                <p className="mt-6 text-[14.5px] leading-relaxed text-fg-2">{lastRound.trade.reason}</p>
                <div className="mt-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5 font-mono text-[13px] text-fg-2 ring-1 ring-inset ring-white/[0.05]">
                  {lastRound.regimeRead}
                </div>
                {lastRound.mode === 'normal' &&
                  lastRound.trade.code === 'EXECUTE' &&
                  lastRound.hederaSwap.pendingConfirmation &&
                  !lastRound.hederaSwap.executed && (
                    <Notice tone="hold" className="mt-5" title="User confirmation required">
                      <p>
                        AI Consensus recommends{' '}
                        <strong className="text-fg">
                          {lastRound.consensus.direction}{' '}
                          {formatSwapNumber(String(lastRound.requestedAmountHbar ?? lastRound.consensus.notionalHbar))}{' '}
                          HBAR of {lastRound.asset}
                        </strong>{' '}
                        ({formatSwapNumber(lastRound.trade.amountIn ?? '0')} {lastRound.trade.tokenIn} →{' '}
                        {lastRound.trade.tokenOut}). Do you want to continue and execute this swap on SaucerSwap V1 from{' '}
                        <Code>USER_WALLET</Code>?
                      </p>
                      {swapExecError && (
                        <div className={cx('mt-2 text-[13px]', TONE_TEXT.down)}>{swapExecError}</div>
                      )}
                      <div className="mt-3.5 flex flex-wrap gap-2.5">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void handleConfirmExecuteSwap()}
                          disabled={executingSwap}
                          busy={executingSwap}
                          icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                        >
                          {executingSwap
                            ? 'Executing swap…'
                            : `Confirm & Execute ${lastRound.consensus.direction}`}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={handleSkipSwap}
                          disabled={executingSwap}
                          icon={<X className="h-3.5 w-3.5" />}
                        >
                          Cancel / Skip Trade
                        </Button>
                      </div>
                    </Notice>
                  )}
                {lastRound.trade.code === 'ESCALATED_OVER_CAP' && (
                  <Button
                    size="sm"
                    className="mt-4"
                    onClick={() => setSelectedMode('oversized-hold')}
                    icon={<ShieldAlert className="h-3.5 w-3.5" />}
                  >
                    Route to vault hold (Scenario 2)
                  </Button>
                )}
              </div>

              <div className="border-t border-white/[0.06] p-6 sm:p-9 lg:border-l lg:border-t-0">
                <div className="text-[14.5px] font-medium text-fg">Vote split</div>
                <SegmentedBar parts={voteParts} className="mt-3" unitLabel=" votes" />
                <div className="mt-8 text-[14.5px] font-medium text-fg">Conviction by agent</div>
                <p className="mb-4 mt-0.5 text-[13.5px] text-fg-3">Bar = confidence · colour = stance</p>
                <MeterList rows={confidenceRows} />
              </div>
            </Card>
          </motion.div>
        ) : (
          <Card className="flex flex-col items-center px-6 py-14 text-center">
            <div className="flex gap-3" aria-hidden>
              {AGENT_ROLES.map((role, i) => (
                <motion.span
                  key={role}
                  animate={{ y: [0, -6, 0] }}
                  transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.2, ease: 'easeInOut' }}
                >
                  <AgentAvatar kind={ROLE_IDENTITY[role].shape} />
                </motion.span>
              ))}
            </div>
            <h3 className="mt-6 text-[17px] font-semibold text-fg">The desk is waiting for its first round</h3>
            <p className="mt-2 max-w-md text-[14.5px] leading-relaxed text-fg-2">
              Run a live round: USER_WALLET pays 0.001 HBAR via Blocky402 x402, then all four agents argue, vote
              and reach a guarded, honest decision.
            </p>
          </Card>
        )}

        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {AGENT_ROLES.map((role, cardIndex) => {
            const replayVote = replay?.votes.find((v) => v.agent === role);
            const vote = replay ? undefined : lastRound?.votes.find((v) => v.agent === role);
            const activeStance = replayVote?.stance ?? vote?.stance;
            const activeConfidence = replayVote?.confidence ?? vote?.confidence;
            const activeProposed = replayVote?.proposedAmountHbar ?? vote?.proposedAmountHbar;
            const activeErc8004Id = replayVote?.erc8004Id ?? vote?.erc8004Id;
            const ensAgent = ensAgents.find((a) => a.label === role || a.label.startsWith(`${role}-`));
            const meta = ROLE_IDENTITY[role];
            const score = vote ? lastRound?.scores[vote.label] : undefined;
            const ensip25Verified = vote?.ensip25Verified ?? ensAgent?.ensip25?.verified ?? false;
            const erc8004Id = activeErc8004Id ?? ensAgent?.ensip25?.agentId;
            const cardVoteKey = replay
              ? `replay-${replay.sequenceNumber}-${role}`
              : `${lastRound?.roundId ?? 'idle'}-${role}`;

            return (
              <motion.div
                key={role}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.7, delay: cardIndex * 0.08, ease: [0.16, 1, 0.3, 1] }}
              >
                <Card as="article" className="flex h-full flex-col p-6">
                  <div className="flex items-start justify-between gap-3">
                    <AgentAvatar kind={meta.shape} />
                    {activeStance ? (
                      <Pill key={cardVoteKey} tone={stanceTone(activeStance)} className="text-[13.5px]">
                        {activeStance}
                      </Pill>
                    ) : replay ? (
                      <Pill tone="outline">Omitted</Pill>
                    ) : (
                      <Pill tone="outline">Ready</Pill>
                    )}
                  </div>
                  <div className="mt-4 flex items-center gap-2">
                    <h3 className="text-[16.5px] font-semibold text-fg">{meta.title}</h3>
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[13px] text-fg-3">
                    {replayVote
                      ? `${replayVote.label}.darwindesk.eth`
                      : (vote?.ensName ?? ensAgent?.fullName ?? `${role}.darwindesk.eth`)}
                  </div>
                  <div className="mt-0.5 text-[13.5px] text-fg-3">{meta.style}</div>

                  {activeStance && activeConfidence !== undefined ? (
                    <div key={cardVoteKey} className="mt-6 flex flex-1 flex-col">
                      <div className="flex items-baseline gap-2">
                        <span className="text-[2.5rem] font-semibold leading-none tracking-[-0.04em] text-fg">
                          <AnimatedNumber value={activeConfidence} format={(n) => `${Math.round(n)}`} />
                          <span className="text-[1.25rem] text-fg-2">%</span>
                        </span>
                        <span className="text-[13.5px] text-fg-3">confidence</span>
                      </div>
                      <Meter
                        value={activeConfidence}
                        tone={stanceTone(activeStance)}
                        className="mt-3"
                        label="Confidence"
                      />
                      {activeProposed !== undefined && (
                        <div className="tnum mt-2 text-[13.5px] text-fg-2">
                          Proposes <span className="font-medium text-fg">{activeProposed} HBAR</span>
                        </div>
                      )}
                      {vote ? (
                        <>
                          <p className="mt-5 text-[14.5px] leading-relaxed text-fg-2">{vote.thesis}</p>
                          <div className="mt-4 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-fg-2 ring-1 ring-inset ring-white/[0.05]">
                            <span className="font-medium text-fg">Catalyst · </span>
                            {vote.keyCatalyst}
                          </div>
                        </>
                      ) : (
                        <p className="mt-5 text-[13.5px] leading-relaxed text-fg-3">
                          Compact HCS Seq #{replay?.sequenceNumber} audit record (on-chain vote, confidence
                          {activeProposed !== undefined ? ', and proposed sizing' : ''}).
                        </p>
                      )}
                    </div>
                  ) : replay ? (
                    <p className="mt-6 flex-1 text-[14px] leading-relaxed text-fg-3">
                      This compact HCS message (#{replay.sequenceNumber}) did not include a vote row for {role}.
                    </p>
                  ) : (
                    <p className="mt-6 flex-1 text-[14.5px] leading-relaxed text-fg-3">
                      Click <span className="text-fg">Run live round</span> above to pay 0.001 HBAR via Blocky402 x402
                      and trigger {role}&apos;s live market analysis.
                    </p>
                  )}

                  <div className="mt-5 flex flex-wrap gap-1.5 border-t border-white/[0.05] pt-4">
                    {ensip25Verified && (
                      <Pill tone="up">
                        <Check className="h-3 w-3" /> ENSIP-25
                      </Pill>
                    )}
                    {erc8004Id && <Pill tone="outline">ERC-8004 #{erc8004Id}</Pill>}
                    {vote && <Pill tone="neutral">{vote.provider}</Pill>}
                    {vote && <Pill tone="outline">PnL {formatPnl(score)}</Pill>}
                  </div>
                </Card>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* ── On-chain receipts ──────────────────────────────────────────── */}
      {lastRound && (
        <Reveal key={`receipts-${lastRound.roundId}`}>
          <Card className="p-6 sm:p-9">
            <SectionTitle
              eyebrow="Five chains of evidence"
              title={`Round ${lastRound.roundId} — on-chain receipts`}
              description="Every step of the round leaves a verifiable transaction."
            />
            <ol className="mt-9 grid gap-8 md:grid-cols-2 xl:grid-cols-5 xl:gap-0">
              <ReceiptStep index={0} step={1} state="ok" icon={<Coins className="h-3.5 w-3.5" />} title="Blocky402 x402">
                <div className="font-mono">0.001 HBAR settled ({lastRound.x402Payment.flow})</div>
                <ExtLink href={lastRound.x402Payment.explorerUrl} className="font-mono text-[13.5px]">
                  {lastRound.x402Payment.transaction.slice(0, 18)}...
                </ExtLink>
              </ReceiptStep>

              <ReceiptStep
                index={1}
                step={2}
                state={lastRound.hederaSwap.executed && lastRound.hederaSwap.result ? 'ok' : lastRound.hederaSwap.error ? 'failed' : 'skipped'}
                icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                title="SaucerSwap V1"
              >
                {lastRound.hederaSwap.executed && lastRound.hederaSwap.result ? (
                  <>
                    <div className="font-mono">
                      {formatSwapNumber(lastRound.hederaSwap.result.amountIn)} {lastRound.hederaSwap.result.tokenInSymbol} →{' '}
                      {formatSwapNumber(lastRound.hederaSwap.result.expectedOut, 4)}{' '}
                      {lastRound.hederaSwap.result.tokenOutSymbol}
                    </div>
                    <ExtLink href={lastRound.hederaSwap.result.explorerUrl} className="font-mono text-[13.5px]">
                      {lastRound.hederaSwap.result.txHash.slice(0, 18)}...
                    </ExtLink>
                  </>
                ) : lastRound.hederaSwap.error ? (
                  <FailureDetail message={lastRound.hederaSwap.error} />
                ) : lastRound.hederaSwap.pendingConfirmation ? (
                  <div>
                    Awaiting user confirmation ({formatSwapNumber(lastRound.trade.amountIn ?? '0')}{' '}
                    {lastRound.trade.tokenIn} → {lastRound.trade.tokenOut})
                  </div>
                ) : (
                  <div>{lastRound.trade.reason}</div>
                )}
              </ReceiptStep>

              <ReceiptStep
                index={2}
                step={3}
                state={
                  !lastRound.vaultAction
                    ? 'skipped'
                    : lastRound.vaultAction.error && !lastRound.vaultAction.txHash
                      ? 'failed'
                      : 'ok'
                }
                icon={<ShieldAlert className="h-3.5 w-3.5" />}
                title="Bloxchain Sepolia"
              >
                {!lastRound.vaultAction ? (
                  <div>No vault leg: Scenario 1 never touches the Sepolia treasury.</div>
                ) : lastRound.vaultAction.error && !lastRound.vaultAction.txHash ? (
                  <FailureDetail message={lastRound.vaultAction.error} />
                ) : (
                  <div className="break-words">{lastRound.vaultAction.detail ?? lastRound.vaultAction.actionType}</div>
                )}
                {lastRound.vaultAction?.explorerUrl && lastRound.vaultAction.txHash && (
                  <ExtLink href={lastRound.vaultAction.explorerUrl} className="font-mono text-[13.5px]">
                    {lastRound.vaultAction.txHash.slice(0, 18)}...
                  </ExtLink>
                )}
              </ReceiptStep>

              <ReceiptStep
                index={3}
                step={4}
                state={
                  lastRound.ensUpdates.some((u) => u.txHash)
                    ? 'ok'
                    : lastRound.ensUpdates.some((u) => u.error)
                      ? 'failed'
                      : 'skipped'
                }
                icon={<Layers className="h-3.5 w-3.5" />}
                title="ENSv2 Signal & PnL"
              >
                {lastRound.ensUpdates.map((u) => (
                  <div key={u.label} className="space-y-1">
                    {u.error ? (
                      <FailureDetail message={u.error} />
                    ) : (
                      <div className="break-words">
                        <span className="font-mono text-fg">{u.fullName ?? u.label}</span>
                        {Object.entries(u.records).map(([k, v]) => (
                          <div key={k} className="text-[13px]">
                            <span className="font-mono text-fg-3">{k.replace('darwindesk.', '')}</span> {v}
                          </div>
                        ))}
                      </div>
                    )}
                    {u.explorerUrl && u.txHash && (
                      <ExtLink href={u.explorerUrl} className="font-mono text-[13.5px]">
                        {u.txHash.slice(0, 18)}...
                      </ExtLink>
                    )}
                  </div>
                ))}
              </ReceiptStep>

              <ReceiptStep
                index={4}
                step={5}
                last
                state={lastRound.hcsAudit.published && lastRound.hcsAudit.result ? 'ok' : 'failed'}
                icon={<Zap className="h-3.5 w-3.5" />}
                title="Hedera HCS Log"
              >
                {lastRound.hcsAudit.published && lastRound.hcsAudit.result ? (
                  <>
                    <div className="tnum font-mono">
                      Topic {lastRound.hcsAudit.result.topicId} · Seq #{lastRound.hcsAudit.result.sequenceNumber} (
                      {lastRound.hcsAudit.result.payloadBytes}B)
                    </div>
                    <ExtLink href={lastRound.hcsAudit.result.txExplorerUrl} className="text-[13.5px]">
                      HashScan HCS proof
                    </ExtLink>
                  </>
                ) : (
                  <FailureDetail message={lastRound.hcsAudit.error ?? 'Not published'} />
                )}
              </ReceiptStep>
            </ol>
          </Card>
        </Reveal>
      )}

      {lastRound?.pruneDecision && (
        <Reveal key={`prune-${lastRound.roundId}`}>
          <Notice
            tone={evolution.stage === 'error' ? 'down' : evolution.stage === 'done' ? 'up' : 'hold'}
            icon={<Flame className="h-4 w-4" />}
            title={`Pruning Event · ${lastRound.pruneDecision.label}.darwindesk.eth`}
          >
            <div>
              {lastRound.pruneDecision.reason} · PnL {formatPnl(lastRound.pruneDecision.score)}.{' '}
              {evolution.stage === 'pruning' && 'Unregistering the subname and revoking its EAC roles…'}
              {evolution.stage === 'spawning' && `Pruned. Spawning ${evolution.spawnLabel}.darwindesk.eth…`}
              {evolution.stage === 'done' && `Evolved into ${evolution.spawnLabel}.darwindesk.eth.`}
              {evolution.stage === 'error' && (
                <>
                  {evolution.error}{' '}
                  <button type="button" className="underline" onClick={() => void runEvolution(lastRound.pruneDecision!.label)}>
                    Retry
                  </button>
                </>
              )}
            </div>
            {evolution.links.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {evolution.links.map((l) => (
                  <ExtLink key={l.url} href={l.url} className="text-[13.5px]">
                    {l.label}
                  </ExtLink>
                ))}
              </div>
            )}
          </Notice>
        </Reveal>
      )}

      <Reveal>
        <PendingHoldsPanel
          holds={treasury?.pendingTransactions ?? []}
          vaultSymbols={treasury?.vaultBalances.map((b) => b.symbol) ?? VAULT_TOKENS}
          riskEnsName={treasury?.actors.risk.ensName ?? 'risk.darwindesk.eth'}
          timeLockPeriodSec={treasury?.timeLockPeriodSec}
          accountExplorerUrl={treasury?.accountExplorerUrl}
          riskWatch={riskWatch}
        />
      </Reveal>

      {/* ── Wallets + audit trail ──────────────────────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-[1fr_1.6fr]">
        <Reveal>
          <Card className="h-full p-6 sm:p-7">
            <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">Desk wallets on Hedera</h3>
            <p className="mb-6 mt-1 text-[14px] text-fg-3">USER_WALLET trades; agents only sign · scaled to the largest</p>
            {hederaState ? (
              <MeterList rows={walletRows} />
            ) : (
              <div className="space-y-5">
                {AGENT_ROLES.map((r) => (
                  <Skeleton key={r} className="h-7 w-full" />
                ))}
              </div>
            )}
          </Card>
        </Reveal>

        <Reveal delay={0.08}>
          <Card className="h-full p-6 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">
                  Hedera Consensus Service audit trail
                </h3>
                <p className="mt-1 text-[14px] text-fg-3">
                  Live Mirror Node feed of consensus decision bundles anchored by DarwinDesk agents. Click any row to
                  replay its on-chain debate.
                </p>
              </div>
              {hederaState?.hcsTopicUrl && (
                <ExtLink href={hederaState.hcsTopicUrl}>Topic {hederaState.hcsTopicId} on HashScan</ExtLink>
              )}
            </div>

            {hederaState && hederaState.recentHcsDecisions.length > 0 ? (
              <div className="-mx-2 mt-5 overflow-x-auto">
                <table className="w-full min-w-[34rem] text-[14px]">
                  <caption className="sr-only">Recent HCS consensus decisions (click to replay)</caption>
                  <thead>
                    <tr className="text-left text-[13px] text-fg-3">
                      <th className="px-2 pb-2.5 font-medium">Seq</th>
                      <th className="px-2 pb-2.5 font-medium">Round</th>
                      <th className="px-2 pb-2.5 font-medium">Asset</th>
                      <th className="px-2 pb-2.5 text-right font-medium">Price</th>
                      <th className="px-2 pb-2.5 font-medium">Decision</th>
                      <th className="px-2 pb-2.5 text-right font-medium">Time / Replay</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {hederaState.recentHcsDecisions.map((msg, i) => {
                      const p = msg.parsedJson;
                      const decision = p ? String(p.pl ?? p.d ?? '') : '';
                      const isActiveReplay = replayingHcs?.sequenceNumber === msg.sequenceNumber;
                      return (
                        <motion.tr
                          key={`${msg.topicId}-${msg.sequenceNumber}`}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isActiveReplay}
                          onClick={() => handleReplayHcs(msg)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleReplayHcs(msg);
                            }
                          }}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ duration: 0.4, delay: i * 0.04 }}
                          className={cx(
                            'group cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                            isActiveReplay ? 'bg-accent/[0.08]' : 'hover:bg-white/[0.05]',
                          )}
                        >
                          <td className="tnum px-2 py-3 font-mono text-fg-2">#{msg.sequenceNumber}</td>
                          {p ? (
                            <>
                              <td className="max-w-[9rem] truncate px-2 py-3 font-mono text-fg-2" title={String(p.r ?? '')}>
                                {String(p.r ?? '')}
                              </td>
                              <td className="px-2 py-3 font-medium text-fg">{String(p.a ?? '')}</td>
                              <td className="tnum px-2 py-3 text-right text-fg">${String(p.p ?? '')}</td>
                              <td className="px-2 py-3">
                                <Pill tone={decisionTone(decision)}>{decision}</Pill>
                              </td>
                            </>
                          ) : (
                            <td colSpan={4} className="max-w-0 truncate px-2 py-3 font-mono text-fg-2">
                              {msg.decodedText}
                            </td>
                          )}
                          <td className="tnum px-2 py-3 text-right text-fg-3" title={`ts ${msg.consensusTimestamp}`}>
                            <div>{formatConsensusTime(msg.consensusTimestamp)}</div>
                            <span
                              className={cx(
                                'inline-flex items-center gap-1 font-mono text-[11px] transition-opacity',
                                isActiveReplay
                                  ? 'text-accent opacity-100'
                                  : 'text-fg-3 opacity-70 group-hover:text-fg group-hover:opacity-100',
                              )}
                            >
                              <Eye className="h-3 w-3" />
                              {isActiveReplay ? 'Replaying' : 'Inspect / Replay'}
                            </span>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-6 rounded-2xl border border-dashed border-white/10 p-6 text-center text-[14.5px] text-fg-3">
                No HCS messages recorded on Mirror Node yet. Run <Code>pnpm hedera:verify</Code> or click{' '}
                <span className="text-fg">Run live round</span> to anchor the first audit bundle.
              </div>
            )}
          </Card>
        </Reveal>
      </div>
    </div>
  );
}
