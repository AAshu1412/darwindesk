'use client';

import { useState } from 'react';
import {
  Activity,
  Dna,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AgentFleetItem } from '@/lib/ens/fleet';

export interface ConsoleLogItem {
  id: string;
  kind: 'success' | 'blocked' | 'evolve' | 'error';
  title: string;
  details: string;
  links?: Array<{ label: string; url: string }>;
  timestamp: string;
}

export function ActionConsole({
  agents,
  onFleetMutated,
}: {
  agents: AgentFleetItem[];
  onFleetMutated: () => Promise<void>;
}) {
  const labels = agents.map((a) => a.label);
  const [selectedAgent, setSelectedAgent] = useState<string>(labels[0] || 'macro');
  const [signalDraft, setSignalDraft] = useState<string>('');
  const [attackerLabel, setAttackerLabel] = useState<string>(labels[0] || 'macro');
  const [targetLabel, setTargetLabel] = useState<string>(labels[2] || labels[1] || 'contrarian');
  const [pruneLabel, setPruneLabel] = useState<string>(labels[1] || labels[0] || 'momentum');

  const [busyAction, setBusyAction] = useState<'update' | 'tamper' | 'evolve' | null>(null);
  const [logs, setLogs] = useState<ConsoleLogItem[]>([]);

  function pushLog(item: Omit<ConsoleLogItem, 'id' | 'timestamp'>) {
    setLogs((prev) => [
      {
        ...item,
        id: `${Date.now()}-${Math.random()}`,
        timestamp: new Date().toISOString().slice(11, 19) + 'Z',
      },
      ...prev.slice(0, 7),
    ]);
  }

  async function handleAllowedUpdate() {
    setBusyAction('update');
    try {
      const res = await fetch('/api/ens/test-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: selectedAgent,
          signalText: signalDraft.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');

      pushLog({
        kind: 'success',
        title: `Allowed EAC Update Confirmed (${data.fullName})`,
        details: `Updated darwindesk.signal -> "${data.signalText}"`,
        links: [{ label: `Sepolia Tx ${data.txHash.slice(0, 10)}…`, url: data.etherscanUrl }],
      });
      setSignalDraft('');
      await onFleetMutated();
    } catch (err) {
      pushLog({
        kind: 'error',
        title: 'Allowed Update Failed',
        details: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTamperAttack() {
    setBusyAction('tamper');
    try {
      const res = await fetch('/api/ens/test-tamper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attackerLabel,
          targetLabel,
          key: attackerLabel === targetLabel ? 'agent-context' : 'darwindesk.pnl',
          value: 'ROGUE_TAMPER_ATTEMPT',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Tamper test failed');

      if (data.blocked) {
        pushLog({
          kind: 'blocked',
          title: `EAC Blocked Tamper Attack (${data.attackerLabel} -> ${data.targetFullName})`,
          details: `Attempted "${data.attemptedKey}" write reverted on-chain: ${data.revert.summary}`,
          links: [{ label: 'Target PermissionedResolver', url: data.resolverUrl }],
        });
      } else {
        pushLog({
          kind: 'error',
          title: 'WARNING: Tamper Was Not Blocked',
          details: data.revert.summary,
        });
      }
    } catch (err) {
      pushLog({
        kind: 'error',
        title: 'Tamper Simulation Error',
        details: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEvolve() {
    setBusyAction('evolve');
    try {
      const res = await fetch('/api/ens/evolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pruneLabel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Evolution failed');

      const links: Array<{ label: string; url: string }> = [
        { label: 'Unregister Tx', url: data.pruned.unregisterUrl },
        { label: 'Deploy Resolver Tx', url: data.spawned.deployResolverUrl },
        { label: 'Grant EAC Tx', url: data.spawned.grantRolesUrl },
        { label: 'Spawn Subname Tx', url: data.spawned.registerSubnameUrl },
      ];

      pushLog({
        kind: 'evolve',
        title: `Pruned ${data.pruned.fullName} -> Spawned ${data.spawned.fullName}`,
        details: `Live Universal Resolver V2 resolved ${data.spawned.fullName} -> ${data.spawned.resolvedAddress} | ERC-8004 #${data.spawned.erc8004AgentId}`,
        links,
      });
      await onFleetMutated();
    } catch (err) {
      pushLog({
        kind: 'error',
        title: 'Prune & Spawn Failed',
        details: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl shadow-black/40">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-white">
            Live Sepolia ENSv2 EAC & Evolution Console
          </h2>
          <p className="text-xs text-slate-400">
            Execute real Sepolia transactions proving scoped PermissionedResolver EAC writes,
            cross-agent tamper reverts, and on-chain subname pruning/spawning.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {/* 1. Test Allowed Update */}
        <div className="rounded-xl border border-emerald-500/25 bg-slate-950/60 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
            <Activity className="h-4 w-4" /> 1. Test Allowed Update
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Agent signs <code className="text-emerald-200">setText(darwindesk.signal)</code> on its
            own resolver proxy.
          </p>
          <div className="mt-3 space-y-2">
            <select
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
              disabled={busyAction !== null || labels.length === 0}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500"
            >
              {labels.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={signalDraft}
              onChange={(e) => setSignalDraft(e.target.value)}
              placeholder="Optional custom signal text..."
              disabled={busyAction !== null}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500"
            />
            <button
              onClick={handleAllowedUpdate}
              disabled={busyAction !== null || labels.length === 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {busyAction === 'update' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              Broadcast Allowed Update
            </button>
          </div>
        </div>

        {/* 2. Simulate Tamper Attack */}
        <div className="rounded-xl border border-rose-500/25 bg-slate-950/60 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-rose-300">
            <ShieldAlert className="h-4 w-4" /> 2. Simulate Tamper Attack
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Attacker tries overwriting another agent&apos;s <code className="text-rose-200">pnl</code>{' '}
            (or its own protected <code className="text-rose-200">agent-context</code>).
          </p>
          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={attackerLabel}
                onChange={(e) => setAttackerLabel(e.target.value)}
                disabled={busyAction !== null || labels.length === 0}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-rose-500"
              >
                {labels.map((l) => (
                  <option key={l} value={l}>
                    From: {l}
                  </option>
                ))}
              </select>
              <select
                value={targetLabel}
                onChange={(e) => setTargetLabel(e.target.value)}
                disabled={busyAction !== null || labels.length === 0}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-rose-500"
              >
                {labels.map((l) => (
                  <option key={l} value={l}>
                    Target: {l}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={handleTamperAttack}
              disabled={busyAction !== null || labels.length === 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-rose-600/90 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
            >
              {busyAction === 'tamper' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              Simulate On-Chain Tamper
            </button>
          </div>
        </div>

        {/* 3. Prune & Spawn Evolution */}
        <div className="rounded-xl border border-amber-500/25 bg-slate-950/60 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
            <Dna className="h-4 w-4" /> 3. Prune & Spawn Evolution
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Revokes EAC, calls <code className="text-amber-200">UserRegistry.unregister()</code>, and
            spawns next-gen subname live.
          </p>
          <div className="mt-3 space-y-2">
            <select
              value={pruneLabel}
              onChange={(e) => setPruneLabel(e.target.value)}
              disabled={busyAction !== null || labels.length === 0}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-500"
            >
              {labels.map((l) => (
                <option key={l} value={l}>
                  Prune: {l}
                </option>
              ))}
            </select>
            <button
              onClick={handleEvolve}
              disabled={busyAction !== null || labels.length === 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-50"
            >
              {busyAction === 'evolve' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Dna className="h-3.5 w-3.5" />
              )}
              Prune & Spawn Replacement
            </button>
          </div>
        </div>
      </div>

      {/* Live Execution Proof Feed */}
      {logs.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-slate-800 pt-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            On-Chain Execution & Revert Proofs
          </div>
          {logs.map((item) => {
            const border =
              item.kind === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/20'
                : item.kind === 'blocked'
                  ? 'border-rose-500/40 bg-rose-950/20'
                  : item.kind === 'evolve'
                    ? 'border-amber-500/40 bg-amber-950/20'
                    : 'border-red-500/40 bg-red-950/20';
            return (
              <div key={item.id} className={`rounded-xl border p-3 text-xs ${border}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{item.title}</span>
                  <span className="font-mono text-[11px] text-slate-400">{item.timestamp}</span>
                </div>
                <p className="mt-1 break-all font-mono text-[11px] text-slate-200">{item.details}</p>
                {item.links && item.links.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.links.map((lnk) => (
                      <a
                        key={lnk.url}
                        href={lnk.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900/80 px-2 py-0.5 font-mono text-[11px] text-sky-300 hover:border-sky-500"
                      >
                        {lnk.label} <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
