'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import type { BloxchainTreasuryState } from '@/lib/bloxchain/operations';
import {
  type DecisionLogEntry,
  reduceRiskWatchUpdate,
} from '@/lib/bloxchain/risk-toast-state';
import type { RiskWatchRunResult } from '@/lib/bloxchain/risk-watch';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import { BloxchainDashboard } from './BloxchainDashboard';
import { FleetView } from './FleetView';
import {
  BRIEFING_DISMISSED_KEY,
  LaunchBriefing,
  type PreloadedDeskData,
} from './LaunchBriefing';
import type { SharedRiskWatchState } from './PendingHoldsPanel';
import { RiskToastContainer, type RiskToastItem } from './RiskToast';
import { type HederaStateResponse, TradingDesk } from './TradingDesk';
import { type UserProfile, UserProfileButton } from './UserProfileDrawer';
import { Ambient, BrandLink } from './ui/Brand';
import { Pill, Segmented } from './ui/kit';
import { Glyph } from './ui/viz';

type TabKey = 'trading' | 'ens' | 'bloxchain';

const WATCH_POLL_INTERVAL_MS = 15_000;

const TABS: Array<{ value: TabKey; label: string; short: string; glyph: 'circle' | 'triangle' | 'square' }> = [
  { value: 'trading', label: 'Trading Desk', short: 'Desk', glyph: 'circle' },
  { value: 'ens', label: 'Agent Fleet', short: 'Fleet', glyph: 'triangle' },
  { value: 'bloxchain', label: 'Treasury Guardrails', short: 'Treasury', glyph: 'square' },
];

export function FleetDashboard({
  initialSnapshot,
  initialError,
  focusAgent = null,
}: {
  initialSnapshot: FleetSnapshot | null;
  initialError?: string | null;
  focusAgent?: string | null;
}) {
  const [showBriefing, setShowBriefing] = useState<boolean | null>(focusAgent ? false : null);
  const [activeTab, setActiveTab] = useState<TabKey>(focusAgent ? 'ens' : 'trading');
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(initialSnapshot);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [refreshing, setRefreshing] = useState(!initialSnapshot && !initialError);

  const [treasury, setTreasury] = useState<BloxchainTreasuryState | null>(null);
  const [treasuryLoading, setTreasuryLoading] = useState(true);
  const [treasuryError, setTreasuryError] = useState<string | null>(null);
  const [preloadedHedera, setPreloadedHedera] = useState<HederaStateResponse | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Shared autonomous Risk Agent Watcher + global cross-tab toast queue
  const [watching, setWatching] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [tickerSource, setTickerSource] = useState<string | null>(null);
  const [decisionLog, setDecisionLog] = useState<DecisionLogEntry[]>([]);
  const [settledIds, setSettledIds] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<RiskToastItem[]>([]);

  const decisionLogRef = useRef<DecisionLogEntry[]>([]);
  const settledIdsRef = useRef<Record<string, boolean>>({});
  const seenToastKeysRef = useRef<Record<string, boolean>>({});
  const watchInFlightRef = useRef(false);
  const initialLoadsStartedRef = useRef(false);

  decisionLogRef.current = decisionLog;
  settledIdsRef.current = settledIds;

  const refreshFleet = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch('/api/ens/fleet', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load fleet');
      setSnapshot(data as FleetSnapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh Sepolia state');
    } finally {
      setRefreshing(false);
    }
  }, []);

  const refreshTreasury = useCallback(async () => {
    setTreasuryLoading(true);
    setTreasuryError(null);
    try {
      const res = await fetch('/api/bloxchain/state', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Bloxchain state');
      setTreasury(data as BloxchainTreasuryState);
    } catch (err) {
      setTreasuryError(err instanceof Error ? err.message : 'Failed to load Sepolia Bloxchain state');
    } finally {
      setTreasuryLoading(false);
    }
  }, []);

  const refreshUserProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError(null);
    try {
      const res = await fetch('/api/user/profile', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Profile lookup failed');
      setUserProfile(data as UserProfile);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Profile lookup failed');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  // Determine on client mount whether the pre-desk briefing was already dismissed this session.
  useEffect(() => {
    if (focusAgent) {
      setShowBriefing(false);
      return;
    }
    try {
      const dismissed = window.sessionStorage.getItem(BRIEFING_DISMISSED_KEY) === '1';
      setShowBriefing(!dismissed);
    } catch {
      setShowBriefing(false);
    }
  }, [focusAgent]);

  // Once the desk itself is visible, ensure live Sepolia fleet + treasury + user profile are populated.
  useEffect(() => {
    if (showBriefing !== false || initialLoadsStartedRef.current) return;
    initialLoadsStartedRef.current = true;
    if (!snapshot && !initialError) {
      void refreshFleet();
    } else {
      setRefreshing(false);
    }
    if (!treasury) {
      void refreshTreasury();
    } else {
      setTreasuryLoading(false);
    }
    if (!userProfile) {
      void refreshUserProfile();
    }
  }, [showBriefing, snapshot, initialError, treasury, userProfile, refreshFleet, refreshTreasury, refreshUserProfile]);

  function handleEnterFromBriefing(preloaded: PreloadedDeskData) {
    initialLoadsStartedRef.current = true;
    if (preloaded.fleet) {
      setSnapshot(preloaded.fleet);
      setRefreshing(false);
    } else if (!snapshot) {
      void refreshFleet();
    }
    if (preloaded.treasury) {
      setTreasury(preloaded.treasury);
      setTreasuryLoading(false);
    } else {
      void refreshTreasury();
    }
    if (preloaded.hedera) {
      setPreloadedHedera(preloaded.hedera as unknown as HederaStateResponse);
    }
    if (preloaded.profile) {
      setUserProfile(preloaded.profile);
    } else {
      void refreshUserProfile();
    }
    setShowBriefing(false);
  }

  const pendingHoldsCount = (treasury?.pendingTransactions ?? []).filter(
    (h) => h.statusName === 'PENDING' && !settledIds[h.txId],
  ).length;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const runRiskWatch = useCallback(async () => {
    if (watchInFlightRef.current) return;
    watchInFlightRef.current = true;
    setWatching(true);
    setWatchError(null);
    try {
      const res = await fetch('/api/risk/watch', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Autonomous risk check failed');
      const result = data as RiskWatchRunResult;
      setLastCheckedAt(result.checkedAt);
      setTickerSource(result.tickerSource);

      const reduced = reduceRiskWatchUpdate({
        result,
        prevLog: decisionLogRef.current,
        prevSettledIds: settledIdsRef.current,
        seenToastKeys: seenToastKeysRef.current,
      });

      seenToastKeysRef.current = reduced.nextSeenToastKeys;
      setDecisionLog(reduced.nextLog);
      setSettledIds(reduced.nextSettledIds);

      if (reduced.newToasts.length > 0) {
        setToasts((prev) => [...reduced.newToasts, ...prev].slice(0, 4));
      }
      if (reduced.hasSettlement) {
        void refreshTreasury();
      }
    } catch (err) {
      setWatchError(err instanceof Error ? err.message : 'Risk watch check failed');
    } finally {
      watchInFlightRef.current = false;
      setWatching(false);
    }
  }, [refreshTreasury]);

  // Keep 15-second autonomous Risk Agent polling active across ALL tabs while pending holds exist.
  useEffect(() => {
    if (showBriefing !== false || pendingHoldsCount === 0) return;
    void runRiskWatch();
    const id = window.setInterval(() => {
      void runRiskWatch();
    }, WATCH_POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [showBriefing, pendingHoldsCount, runRiskWatch]);

  function goTo(tab: TabKey) {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (showBriefing === null) {
    return <div className="min-h-screen bg-canvas" aria-busy="true" />;
  }

  if (showBriefing) {
    return <LaunchBriefing onEnter={handleEnterFromBriefing} />;
  }

  const sharedRiskWatch: SharedRiskWatchState = {
    watching,
    watchError,
    lastCheckedAt,
    tickerSource,
    decisionLog,
    settledIds,
  };

  return (
    <div className="relative flex min-h-screen flex-col">
      <Ambient />

      {/* ── Navigation ────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-canvas/70 backdrop-blur-2xl backdrop-saturate-150">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-5 py-3 sm:px-8 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Link
                href="/"
                aria-label="Back to home"
                className="hidden h-8 w-8 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-white/[0.06] hover:text-fg sm:inline-flex"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <BrandLink />
            </div>
            <Pill
              tone="up"
              dot
              pulse
              className="md:hidden"
              title="All 4 ENSv2 agents sign transactions server-side using their own scoped Sepolia & Hedera testnet wallets so judges can test live on-chain execution immediately."
            >
              Live testnet
            </Pill>
          </div>

          <Segmented
            role="tablist"
            ariaLabel="DarwinDesk Modules"
            layoutId="app-tab"
            idPrefix="tab"
            value={activeTab}
            onChange={setActiveTab}
            className="w-full md:w-auto"
            options={TABS.map((t) => ({
              value: t.value,
              label: (
                <>
                  <Glyph kind={t.glyph} className="h-2.5 w-2.5" fillClass="bg-current" />
                  <span className="hidden sm:inline">{t.label}</span>
                  <span className="sm:hidden">{t.short}</span>
                </>
              ),
            }))}
          />

          <div className="flex items-center gap-4">
            <UserProfileButton
              profile={userProfile}
              loading={profileLoading}
              error={profileError}
              onRefresh={refreshUserProfile}
            />
            <div
              className="hidden items-center gap-3 md:flex"
              title="All 4 ENSv2 agents sign transactions server-side using their own scoped Sepolia & Hedera testnet wallets so judges can test live on-chain execution immediately."
            >
              <div className="text-right leading-tight">
                <div className="text-[13.5px] font-medium text-fg">Autonomous agent mode</div>
                <div className="text-[12.5px] text-fg-3">1-click live testnet · no wallet needed</div>
              </div>
              <span className="relative inline-flex h-2.5 w-2.5">
                <span className="absolute inset-0 animate-ping rounded-full bg-up opacity-60" />
                <span className="relative h-2.5 w-2.5 rounded-full bg-up" />
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* ── Module canvas ─────────────────────────────────────────────────── */}
      <main
        id="tab-panel"
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        className="mx-auto w-full max-w-[1320px] flex-1 px-5 pb-24 pt-10 sm:px-8 sm:pt-14"
      >
        {/* Keep Tab 1 mounted across tab switches so live debate state, confirmations, and receipts persist */}
        <div className={activeTab === 'trading' ? 'block' : 'hidden'} aria-hidden={activeTab !== 'trading'}>
          <TradingDesk
            fleetSnapshot={snapshot}
            treasury={treasury}
            onRefreshTreasury={refreshTreasury}
            onRefreshUserProfile={refreshUserProfile}
            initialHederaState={preloadedHedera}
            riskWatch={sharedRiskWatch}
            onOpenEnsTab={() => goTo('ens')}
            onOpenBloxchainTab={() => goTo('bloxchain')}
          />
        </div>

        {activeTab !== 'trading' && (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -8, filter: 'blur(6px)' }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'bloxchain' ? (
                <BloxchainDashboard
                  treasury={treasury}
                  loading={treasuryLoading}
                  error={treasuryError}
                  onRefresh={refreshTreasury}
                  riskWatch={sharedRiskWatch}
                />
              ) : (
                <FleetView
                  snapshot={snapshot}
                  error={error}
                  refreshing={refreshing}
                  onRefresh={refreshFleet}
                  focusAgent={focusAgent}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </main>

      <footer className="border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-5 py-6 text-[13.5px] text-fg-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>DarwinDesk · Evolutionary multi-agent DeFi desk</span>
          <span>Hedera Testnet · ENSv2 on Sepolia · Bloxchain on Sepolia</span>
        </div>
      </footer>

      <RiskToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
