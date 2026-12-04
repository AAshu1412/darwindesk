'use client';

import { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  Layers,
  RefreshCw,
  ShieldCheck,
  TerminalSquare,
} from 'lucide-react';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import { SEPOLIA_ENSV2_ADDRESSES, sepoliaAddressUrl, sepoliaEnsExplorerUrl } from '@/lib/ens/addresses';
import { AgentCard } from './AgentCard';
import { ActionConsole } from './ActionConsole';
import { BloxchainDashboard } from './BloxchainDashboard';
import { TradingDesk } from './TradingDesk';

export function FleetDashboard({
  initialSnapshot,
  initialError,
}: {
  initialSnapshot: FleetSnapshot | null;
  initialError?: string | null;
}) {
  const [activeTab, setActiveTab] = useState<'trading' | 'ens' | 'bloxchain'>('trading');
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(initialSnapshot);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [refreshing, setRefreshing] = useState(false);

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

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Phase Track Switcher */}
      <nav
        aria-label="DarwinDesk Modules"
        className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-2"
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('trading')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'trading'
                ? 'bg-violet-600 text-white shadow-lg shadow-violet-950/50'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Live Trading Desk
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ens')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'ens'
                ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950/50'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            ENSv2 Fleet
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bloxchain')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'bloxchain'
                ? 'bg-cyan-600 text-white shadow-lg shadow-cyan-950/50'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Bloxchain Guardrails
          </button>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <div
            title="All 4 ENSv2 agents sign transactions server-side using their own scoped Sepolia & Hedera testnet wallets so judges can test live on-chain execution immediately."
            className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-300"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Autonomous Agent Mode · 1-Click Live Testnet Execution (No Wallet Needed)
          </div>
          <span className="px-1 text-[11px] text-slate-400">
            All 4 ENSv2 agents sign transactions server-side via scoped Sepolia &amp; Hedera testnet wallets.
          </span>
        </div>
      </nav>

      {activeTab === 'trading' ? (
        <TradingDesk
          fleetSnapshot={snapshot}
          onOpenEnsTab={() => setActiveTab('ens')}
          onOpenBloxchainTab={() => setActiveTab('bloxchain')}
        />
      ) : activeTab === 'bloxchain' ? (
        <BloxchainDashboard />
      ) : (
        <>
      {/* Top Banner */}
      <header className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900/95 to-emerald-950/30 p-6 shadow-2xl shadow-black/50">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Layers className="h-3.5 w-3.5" />
              Phase 1 · ENSv2 + ENSIP-25/26/28/31 · Ethereum Sepolia
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              DarwinDesk — ENSv2 Agent Fleet Explorer
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Hierarchical <code className="text-slate-200">UserRegistry</code> subnames, per-agent{' '}
              <code className="text-slate-200">PermissionedResolver</code> proxies with scoped EAC
              isolation, and 100% live resolution through Universal Resolver V2.
            </p>
          </div>

          <button
            onClick={refreshFleet}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/60 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Syncing Sepolia…' : 'Refresh Live State'}
          </button>
        </div>

        {/* Registry Metadata Strip */}
        {snapshot && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">Parent Domain</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-white">{snapshot.parentDomain}</span>
                <a
                  href={sepoliaEnsExplorerUrl(snapshot.parentDomain)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-400 hover:text-emerald-300"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">Subregistry (UserRegistry)</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                {snapshot.userRegistryAddress ? (
                  <>
                    <span className="font-mono text-slate-200">
                      {snapshot.userRegistryAddress.slice(0, 10)}…
                      {snapshot.userRegistryAddress.slice(-6)}
                    </span>
                    <div className="flex items-center gap-2">
                      {snapshot.isCanonicalRegistry && (
                        <span
                          title="Verified via UniversalHelper.findCanonicalRegistry()"
                          className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Canonical
                        </span>
                      )}
                      <a
                        href={sepoliaAddressUrl(snapshot.userRegistryAddress)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sky-400 hover:text-sky-300"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </>
                ) : (
                  <span className="font-mono text-amber-300">Not attached yet</span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">Sepolia ETHRegistry (ENSv2)</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="font-mono text-slate-200">
                  {SEPOLIA_ENSV2_ADDRESSES.ETHRegistry.slice(0, 10)}…
                  {SEPOLIA_ENSV2_ADDRESSES.ETHRegistry.slice(-6)}
                </span>
                <a
                  href={sepoliaAddressUrl(SEPOLIA_ENSV2_ADDRESSES.ETHRegistry)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-400 hover:text-sky-300"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">Active Fleet & Discovery</div>
              <div className="mt-1 flex items-center justify-between">
                <span className="font-mono font-semibold text-emerald-300">
                  {snapshot.agents.length} Active Agent{snapshot.agents.length === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
                  <ShieldCheck className="h-3 w-3 text-emerald-400" />
                  {snapshot.discoverySource}
                </span>
              </div>
            </div>
          </div>
        )}
      </header>

      {error && (
        <div className="mt-6 rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Uninitialized Onboarding Notice */}
      {snapshot && snapshot.discoverySource === 'uninitialized' && (
        <section className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-950/20 p-6">
          <div className="flex items-center gap-2 text-base font-bold text-amber-300">
            <TerminalSquare className="h-5 w-5" />
            Sepolia Fleet Not Bootstrapped Yet for {snapshot.parentDomain}
          </div>
          <p className="mt-2 text-sm text-slate-300">
            No <code className="text-amber-200">UserRegistry</code> subregistry is attached to{' '}
            <code className="text-amber-200">{snapshot.parentDomain}</code> on Sepolia yet. Run the
            bootstrap CLI to register the parent domain, deploy the subregistry &amp; per-agent
            resolvers, mint ERC-8004 identities, and configure EAC:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-300">
            {`pnpm ens:wallets\n# Fund DESK_OWNER with Sepolia ETH, populate .env.local\npnpm ens:bootstrap\npnpm ens:verify-eac`}
          </pre>
        </section>
      )}

      {/* Interactive EAC & Evolution Console */}
      {snapshot && snapshot.agents.length > 0 && (
        <div className="mt-6">
          <ActionConsole agents={snapshot.agents} onFleetMutated={refreshFleet} />
        </div>
      )}

      {/* Agent Fleet Cards */}
      {snapshot && snapshot.agents.length > 0 && (
        <section className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
              Live On-Chain Specialist Agents ({snapshot.agents.length})
            </h2>
            <span className="font-mono text-xs text-slate-500">
              Synced: {new Date(snapshot.fetchedAt).toLocaleTimeString()}
            </span>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {snapshot.agents.map((agent) => (
              <AgentCard
                key={agent.fullName}
                agent={agent}
                erc8004Registry={snapshot.erc8004RegistryAddress}
              />
            ))}
          </div>
        </section>
      )}
        </>
      )}
    </main>
  );
}
