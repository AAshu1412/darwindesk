'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Lock, Radio, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AgentFleetItem } from '@/lib/ens/fleet';
import { sepoliaAddressUrl, sepoliaNftUrl } from '@/lib/ens/addresses';
import { Card, Disclosure, ExtLink, HashChip, Pill, cx } from './ui/kit';
import { AgentAvatar } from './ui/viz';
import { roleIdentity } from './ui/roles';

function RecordRow({ ensip, title, children }: { ensip: string; title: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 border-t border-white/[0.05] py-3.5 first:border-t-0">
      <div className="text-[12.5px] font-medium text-fg-3">
        ENSIP
        <div className="text-[17px] font-semibold leading-tight text-fg">{ensip}</div>
      </div>
      <div className="min-w-0">
        <div className="text-[14px] font-medium text-fg">{title}</div>
        <div className="mt-1.5 text-[14px] text-fg-2">{children}</div>
      </div>
    </div>
  );
}

export function AgentCard({
  agent,
  erc8004Registry,
  index = 0,
  focused = false,
}: {
  agent: AgentFleetItem;
  erc8004Registry: string;
  index?: number;
  focused?: boolean;
}) {
  const baseRole = agent.label.replace(/-v\d+$/, '');
  const identity = roleIdentity(baseRole);
  const genMatch = agent.label.match(/-v(\d+)$/);
  const generation = genMatch ? Number(genMatch[1]) : 1;
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focused) wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focused]);

  return (
    <motion.div
      ref={wrapRef}
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.7, delay: index * 0.08, ease: [0.16, 1, 0.3, 1] }}
    >
      <Card
        as="article"
        className={cx('flex h-full flex-col p-6', focused && 'ring-2 ring-accent/70')}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <AgentAvatar kind={identity.shape} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-fg-2">
                <span className="capitalize">{baseRole}</span>
                <span className="text-fg-3">·</span>
                <span>Gen {generation}</span>
              </div>
              <h3 className="mt-0.5 break-all font-mono text-[16px] font-medium text-fg">{agent.fullName}</h3>
            </div>
          </div>
          <ExtLink href={agent.ensExplorerUrl} className="shrink-0 text-[14px]">
            ENS App
          </ExtLink>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {agent.ensip25?.verified ? (
            <Pill tone="up">
              <ShieldCheck className="h-3 w-3" />
              ENSIP-25 Verified #{agent.ensip25.agentId}
            </Pill>
          ) : (
            <Pill tone="hold">
              <ShieldAlert className="h-3 w-3" />
              ENSIP-25 Unverified
            </Pill>
          )}
          <Pill tone={agent.eacPermissions.canWriteSignal ? 'up' : 'neutral'}>
            {agent.eacPermissions.canWriteSignal ? '✓' : '✗'} signal
          </Pill>
          <Pill tone={agent.eacPermissions.canWritePnl ? 'up' : 'neutral'}>
            {agent.eacPermissions.canWritePnl ? '✓' : '✗'} pnl
          </Pill>
          <Pill tone={agent.eacPermissions.canWriteProtectedIdentity ? 'down' : 'neutral'}>
            <Lock className="h-3 w-3" />
            {agent.eacPermissions.canWriteProtectedIdentity ? 'IDENTITY UNLOCKED' : 'identity locked'}
          </Pill>
        </div>

        {/* Live signal — the headline of the card */}
        <div className="mt-5 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-inset ring-white/[0.05]">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-fg-3">
            <Radio className="h-3.5 w-3.5 text-up-text" />
            Live signal · <span className="font-mono">darwindesk.signal</span>
          </div>
          <p className="mt-2 font-mono text-[15px] leading-relaxed text-fg">
            {agent.signal ?? 'No live signal set'}
          </p>
          <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-white/[0.05] pt-3">
            <span className="text-[13px] text-fg-3">
              Performance · <span className="font-mono">darwindesk.pnl</span>
            </span>
            <span className="text-right font-mono text-[14.5px] text-fg">{agent.pnl ?? 'No PnL recorded'}</span>
          </div>
        </div>

        {/* Records (progressive disclosure) */}
        <Disclosure label="On-chain records" className="mt-4 border-t border-white/[0.05] pt-2">
          <div className="grid grid-cols-2 gap-3 pb-3">
            <div className="min-w-0">
              <div className="mb-1 text-[13px] text-fg-3">Resolved agent EOA</div>
              <HashChip
                value={agent.resolvedAddress ?? agent.owner}
                href={sepoliaAddressUrl(agent.resolvedAddress ?? agent.owner)}
              />
            </div>
            <div className="min-w-0">
              <div className="mb-1 text-[13px] text-fg-3">PermissionedResolver</div>
              {agent.resolverAddress ? (
                <HashChip value={agent.resolverAddress} href={sepoliaAddressUrl(agent.resolverAddress)} />
              ) : (
                <span className="text-[14px] text-fg-3">None</span>
              )}
            </div>
          </div>

          {agent.ensip25 && (
            <RecordRow ensip="25" title="ERC-8004 Binding">
              <ExtLink href={sepoliaNftUrl(erc8004Registry, agent.ensip25.agentId)} className="text-[14px]">
                Agent #{agent.ensip25.agentId}
              </ExtLink>
              <div className="mt-1 truncate font-mono text-[12.5px] text-fg-3" title={agent.ensip25.rawKey}>
                {agent.ensip25.rawKey}
              </div>
            </RecordRow>
          )}

          <RecordRow ensip="26" title="Agent context & endpoints">
            {agent.ensip26.context && (
              <p className="line-clamp-3 whitespace-pre-line leading-relaxed">{agent.ensip26.context}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-4">
              {agent.ensip26.endpoints.mcp && <ExtLink href={agent.ensip26.endpoints.mcp}>MCP</ExtLink>}
              {agent.ensip26.endpoints.a2a && <ExtLink href={agent.ensip26.endpoints.a2a}>A2A</ExtLink>}
              {agent.ensip26.endpoints.web && <ExtLink href={agent.ensip26.endpoints.web}>Web</ExtLink>}
            </div>
          </RecordRow>

          <RecordRow ensip="28" title="Signed owned accounts">
            {agent.ensip28.accounts.length === 0 ? (
              <span className="text-fg-3">No ENSIP-28 owned accounts published</span>
            ) : (
              <ul className="space-y-1.5">
                {agent.ensip28.accounts.map((acc) => (
                  <li key={`${acc.chainId}-${acc.address}`} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      {acc.verified ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-up-text" aria-label="verified" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-hold-text" aria-label="unverified" />
                      )}
                      {acc.chainId === '296'
                        ? 'Hedera (296)'
                        : acc.chainId === '11155111'
                          ? 'Sepolia (11155111)'
                          : `Chain ${acc.chainId}`}
                    </span>
                    <span className="font-mono text-[13px] text-fg-3">
                      {acc.address.slice(0, 6)}…{acc.address.slice(-4)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </RecordRow>

          <RecordRow ensip="31" title="Payment preferences (ERC-7930)">
            {!agent.ensip31.valid ? (
              <span className="text-down-text">Rejected malformed ENSIP-31 record: {agent.ensip31.error}</span>
            ) : agent.ensip31.preferences.length === 0 ? (
              <span className="text-fg-3">No preferences set</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {agent.ensip31.preferences.map((pref, idx) => (
                  <Pill key={`${pref.erc7930Hex}-${idx}`} title={pref.erc7930Hex} tone="outline">
                    {pref.assetSymbol} · {pref.chainName}
                  </Pill>
                ))}
              </div>
            )}
          </RecordRow>
        </Disclosure>
      </Card>
    </motion.div>
  );
}
