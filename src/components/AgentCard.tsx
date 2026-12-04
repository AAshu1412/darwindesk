'use client';

import {
  CheckCircle2,
  Coins,
  ExternalLink,
  KeyRound,
  Lock,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type { AgentFleetItem } from '@/lib/ens/fleet';
import { sepoliaAddressUrl, sepoliaNftUrl } from '@/lib/ens/addresses';

function shortAddr(addr: string | null | undefined): string {
  if (!addr) return '—';
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

const ROLE_BADGE: Record<string, string> = {
  macro: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  momentum: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  contrarian: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  risk: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
};

export function AgentCard({
  agent,
  erc8004Registry,
}: {
  agent: AgentFleetItem;
  erc8004Registry: string;
}) {
  const baseRole = agent.label.replace(/-v\d+$/, '');
  const roleBadge =
    ROLE_BADGE[baseRole] ?? 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300';
  const genMatch = agent.label.match(/-v(\d+)$/);
  const generation = genMatch ? Number(genMatch[1]) : 1;

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 shadow-lg shadow-black/30 backdrop-blur transition hover:border-slate-700">
      <div>
        {/* Card Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider ${roleBadge}`}
              >
                {baseRole} · Gen {generation}
              </span>
              {agent.ensip25?.verified ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  ENSIP-25 Verified #{agent.ensip25.agentId}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  ENSIP-25 Unverified
                </span>
              )}
            </div>
            <h3 className="mt-2 font-mono text-lg font-bold text-white">{agent.fullName}</h3>
          </div>

          <a
            href={agent.ensExplorerUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-500 hover:text-white"
          >
            ENS App <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        {/* Addresses & Token */}
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
            <div className="text-slate-400">Resolved Agent EOA</div>
            <a
              href={
                agent.resolvedAddress
                  ? sepoliaAddressUrl(agent.resolvedAddress)
                  : sepoliaAddressUrl(agent.owner)
              }
              target="_blank"
              rel="noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 font-mono text-slate-200 hover:text-emerald-300"
            >
              {shortAddr(agent.resolvedAddress ?? agent.owner)}
              <ExternalLink className="h-3 w-3 opacity-60" />
            </a>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
            <div className="text-slate-400">PermissionedResolver</div>
            {agent.resolverAddress ? (
              <a
                href={sepoliaAddressUrl(agent.resolverAddress)}
                target="_blank"
                rel="noreferrer"
                className="mt-0.5 inline-flex items-center gap-1 font-mono text-slate-200 hover:text-emerald-300"
              >
                {shortAddr(agent.resolverAddress)}
                <ExternalLink className="h-3 w-3 opacity-60" />
              </a>
            ) : (
              <span className="mt-0.5 block font-mono text-slate-500">None</span>
            )}
          </div>
        </div>

        {/* Live Signal & PnL */}
        <div className="mt-3 space-y-2">
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
              <Radio className="h-3.5 w-3.5" /> Live Signal (`darwindesk.signal`)
            </div>
            <p className="mt-1 font-mono text-xs leading-relaxed text-emerald-100">
              {agent.signal ?? 'No live signal set'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Performance (`darwindesk.pnl`)
            </div>
            <p className="mt-0.5 font-mono text-xs text-slate-200">
              {agent.pnl ?? 'No PnL recorded'}
            </p>
          </div>
        </div>

        {/* ENSIP-25 Details */}
        {agent.ensip25 && (
          <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span className="font-semibold text-slate-300">ENSIP-25 · ERC-8004 Binding</span>
              <a
                href={sepoliaNftUrl(erc8004Registry, agent.ensip25.agentId)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
              >
                Agent #{agent.ensip25.agentId} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
              {agent.ensip25.rawKey}
            </div>
          </div>
        )}

        {/* ENSIP-26 Context & Endpoints */}
        <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300">
            <Terminal className="h-3.5 w-3.5 text-sky-400" />
            ENSIP-26 · Agent Context & Endpoints
          </div>
          {agent.ensip26.context && (
            <p className="mt-1.5 line-clamp-2 whitespace-pre-line text-[11px] text-slate-400">
              {agent.ensip26.context}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {agent.ensip26.endpoints.mcp && (
              <a
                href={agent.ensip26.endpoints.mcp}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1 font-mono text-[11px] text-sky-300 hover:bg-sky-500/20"
              >
                MCP <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
            {agent.ensip26.endpoints.a2a && (
              <a
                href={agent.ensip26.endpoints.a2a}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 font-mono text-[11px] text-indigo-300 hover:bg-indigo-500/20"
              >
                A2A <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
            {agent.ensip26.endpoints.web && (
              <a
                href={agent.ensip26.endpoints.web}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-300 hover:text-white"
              >
                Web <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
        </div>

        {/* ENSIP-28 Owned Accounts */}
        <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300">
            <KeyRound className="h-3.5 w-3.5 text-violet-400" />
            ENSIP-28 · Signed Owned Accounts
          </div>
          <div className="mt-2 space-y-1.5">
            {agent.ensip28.accounts.length === 0 ? (
              <div className="text-[11px] text-slate-500">No ENSIP-28 owned accounts published</div>
            ) : (
              agent.ensip28.accounts.map((acc) => (
                <div
                  key={`${acc.chainId}-${acc.address}`}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2">
                    {acc.verified ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <span className="font-mono text-[11px] text-slate-200">
                      {acc.chainId === '296'
                        ? 'Hedera (296)'
                        : acc.chainId === '11155111'
                          ? 'Sepolia (11155111)'
                          : `Chain ${acc.chainId}`}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {shortAddr(acc.address)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* ENSIP-31 Payment Preferences */}
        <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300">
            <Coins className="h-3.5 w-3.5 text-amber-400" />
            ENSIP-31 · Payment Preferences (ERC-7930)
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {!agent.ensip31.valid ? (
              <span className="text-[11px] text-rose-400">
                Rejected malformed ENSIP-31 record: {agent.ensip31.error}
              </span>
            ) : agent.ensip31.preferences.length === 0 ? (
              <span className="text-[11px] text-slate-500">No preferences set</span>
            ) : (
              agent.ensip31.preferences.map((pref, idx) => (
                <span
                  key={`${pref.erc7930Hex}-${idx}`}
                  title={pref.erc7930Hex}
                  className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-200"
                >
                  {pref.assetSymbol} · {pref.chainName}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* EAC Scoped Matrix Footer */}
      <div className="mt-4 border-t border-slate-800/80 pt-3 text-[11px]">
        <div className="mb-1.5 font-semibold uppercase tracking-wider text-slate-400">
          EAC Scoped Permissions
        </div>
        <div className="flex flex-wrap gap-1.5 font-mono">
          <span
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${
              agent.eacPermissions.canWriteSignal
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {agent.eacPermissions.canWriteSignal ? '✓' : '✗'} signal
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${
              agent.eacPermissions.canWritePnl
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {agent.eacPermissions.canWritePnl ? '✓' : '✗'} pnl
          </span>
          <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-2 py-0.5 text-rose-300">
            <Lock className="h-2.5 w-2.5" />
            {agent.eacPermissions.canWriteProtectedIdentity
              ? 'IDENTITY UNLOCKED'
              : 'identity locked'}
          </span>
        </div>
      </div>
    </div>
  );
}
