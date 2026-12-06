'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import { BloxchainDashboard } from './BloxchainDashboard';
import { FleetView } from './FleetView';
import { TradingDesk } from './TradingDesk';
import { UserProfileButton } from './UserProfileDrawer';
import { Ambient, BrandLink } from './ui/Brand';
import { Pill, Segmented } from './ui/kit';
import { Glyph } from './ui/viz';

type TabKey = 'trading' | 'ens' | 'bloxchain';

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
  const [activeTab, setActiveTab] = useState<TabKey>(focusAgent ? 'ens' : 'trading');
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(initialSnapshot);
  const [error, setError] = useState<string | null>(initialError ?? null);
  // When the page shell arrives without a snapshot, the fleet is fetched client-side
  // so navigation to /app never waits on Sepolia RPC reads.
  const needsInitialLoad = !initialSnapshot && !initialError;
  const [refreshing, setRefreshing] = useState(needsInitialLoad);
  const initialLoadStarted = useRef(!needsInitialLoad);

  async function refreshFleet() {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch('/api/ens/fleet', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load fleet');
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh Sepolia state');
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refreshFleet();
  });

  function goTo(tab: TabKey) {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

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
          <UserProfileButton />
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
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -8, filter: 'blur(6px)' }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeTab === 'trading' ? (
              <TradingDesk
                fleetSnapshot={snapshot}
                onOpenEnsTab={() => goTo('ens')}
                onOpenBloxchainTab={() => goTo('bloxchain')}
              />
            ) : activeTab === 'bloxchain' ? (
              <BloxchainDashboard />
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
      </main>

      <footer className="border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-5 py-6 text-[13.5px] text-fg-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>DarwinDesk · Evolutionary multi-agent DeFi desk</span>
          <span>Hedera Testnet · ENSv2 on Sepolia · Bloxchain on Sepolia</span>
        </div>
      </footer>
    </div>
  );
}
