'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Activity, Ban, CircleAlert, Dna, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AgentFleetItem } from '@/lib/ens/fleet';
import { readJsonResponse } from '@/lib/http';
import { ActionCard } from './ui/ActionCard';
import {
  Button,
  Card,
  Code,
  ExtLink,
  FieldLabel,
  SectionTitle,
  Select,
  TextInput,
  TONE_TEXT,
  cx,
  type Tone,
} from './ui/kit';

export interface ConsoleLogItem {
  id: string;
  kind: 'success' | 'blocked' | 'evolve' | 'error';
  title: string;
  details: string;
  links?: Array<{ label: string; url: string }>;
  timestamp: string;
}

const LOG_STYLE: Record<ConsoleLogItem['kind'], { tone: Tone; label: string; Icon: typeof Activity }> = {
  success: { tone: 'up', label: 'Allowed', Icon: ShieldCheck },
  blocked: { tone: 'down', label: 'Reverted', Icon: Ban },
  evolve: { tone: 'hold', label: 'Evolved', Icon: Dna },
  error: { tone: 'down', label: 'Error', Icon: CircleAlert },
};

const LOG_DOT: Record<Tone, string> = {
  up: 'bg-up/15 ring-up/30',
  down: 'bg-down/15 ring-down/30',
  hold: 'bg-hold/15 ring-hold/30',
  neutral: 'bg-white/10 ring-white/20',
  accent: 'bg-accent/15 ring-accent/30',
};

export function ActionConsole({
  agents,
  onFleetMutated,
}: {
  agents: AgentFleetItem[];
  onFleetMutated: () => Promise<void>;
}) {
  const labels = agents.map((a) => a.label);
  const [selectedAgent, setSelectedAgent] = useState<string>(labels[0] || 'regime');
  const [signalDraft, setSignalDraft] = useState<string>('');
  const [attackerLabel, setAttackerLabel] = useState<string>(labels[0] || 'regime');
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
      const data = await readJsonResponse<{
        fullName: string;
        signalText: string;
        txHash: string;
        etherscanUrl: string;
      }>(res, 'Update failed');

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
      const data = await readJsonResponse<{
        blocked: boolean;
        attackerLabel: string;
        targetFullName: string;
        attemptedKey: string;
        resolverUrl: string;
        revert: { summary: string };
      }>(res, 'Tamper test failed');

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
      const postStep = async (step: 'prune' | 'spawn', spawnLabel?: string) => {
        const res = await fetch('/api/ens/evolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pruneLabel, step, spawnLabel }),
        });
        return readJsonResponse<{
          spawnLabel: string;
          pruned: {
            fullName: string;
            alreadyUnregistered?: boolean;
            revokedUrl?: string | null;
            unregisterUrl?: string | null;
          } | null;
          spawned: {
            fullName: string;
            erc8004AgentId: string;
            alreadyRegistered?: boolean;
            deployResolverUrl?: string | null;
            grantRolesUrl?: string | null;
            registerSubnameUrl?: string | null;
            resolvedAddress: string | null;
          } | null;
        }>(res, `Evolution ${step} failed`);
      };

      const pruneData = await postStep('prune');
      const spawnData = await postStep('spawn', pruneData.spawnLabel);

      const links: Array<{ label: string; url: string }> = [
        ...(pruneData.pruned?.revokedUrl
          ? [{ label: 'Revoke EAC Tx', url: pruneData.pruned.revokedUrl }]
          : []),
        ...(pruneData.pruned?.unregisterUrl
          ? [{ label: 'Unregister Tx', url: pruneData.pruned.unregisterUrl }]
          : []),
        ...(spawnData.spawned?.deployResolverUrl
          ? [{ label: 'Deploy Resolver Tx', url: spawnData.spawned.deployResolverUrl }]
          : []),
        ...(spawnData.spawned?.grantRolesUrl
          ? [{ label: 'Grant EAC Tx', url: spawnData.spawned.grantRolesUrl }]
          : []),
        ...(spawnData.spawned?.registerSubnameUrl
          ? [{ label: 'Spawn Subname Tx', url: spawnData.spawned.registerSubnameUrl }]
          : []),
      ];

      pushLog({
        kind: 'evolve',
        title: `Pruned ${pruneData.pruned?.fullName ?? pruneLabel} -> Spawned ${spawnData.spawned?.fullName ?? pruneData.spawnLabel}`,
        details: `Live Universal Resolver V2 resolved ${spawnData.spawned?.fullName ?? pruneData.spawnLabel} -> ${spawnData.spawned?.resolvedAddress ?? 'pending'} | ERC-8004 #${spawnData.spawned?.erc8004AgentId ?? '?'}`,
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

  const locked = busyAction !== null || labels.length === 0;

  return (
    <section className="space-y-6">
      <SectionTitle
        eyebrow="Real Sepolia transactions"
        title="EAC & evolution console"
        description="Execute real Sepolia transactions proving scoped PermissionedResolver EAC writes, cross-agent tamper reverts, and on-chain subname pruning/spawning."
      />

      <div className="grid gap-5 lg:grid-cols-3">
        {/* 1. Test Allowed Update */}
        <ActionCard
          index={0}
          step="01"
          tone="up"
          icon={<Activity className="h-[18px] w-[18px]" />}
          title="Test allowed update"
          outcome="Expected: transaction confirms"
          description={
            <>
              Agent signs <Code>setText(darwindesk.signal)</Code> on its own resolver proxy.
            </>
          }
        >
          <div>
            <FieldLabel htmlFor="eac-update-agent">Agent</FieldLabel>
            <Select
              id="eac-update-agent"
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
              disabled={locked}
            >
              {labels.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <FieldLabel htmlFor="eac-update-signal">Signal text</FieldLabel>
            <TextInput
              id="eac-update-signal"
              type="text"
              value={signalDraft}
              onChange={(e) => setSignalDraft(e.target.value)}
              placeholder="Optional custom signal text..."
              disabled={busyAction !== null}
            />
          </div>
          <Button
            variant="up"
            className="w-full"
            onClick={handleAllowedUpdate}
            disabled={locked}
            busy={busyAction === 'update'}
            icon={<ShieldCheck className="h-4 w-4" />}
          >
            Broadcast allowed update
          </Button>
        </ActionCard>

        {/* 2. Simulate Tamper Attack */}
        <ActionCard
          index={1}
          step="02"
          tone="down"
          icon={<ShieldAlert className="h-[18px] w-[18px]" />}
          title="Simulate tamper attack"
          outcome="Expected: reverted on-chain"
          description={
            <>
              Attacker tries overwriting another agent&apos;s <Code>pnl</Code> (or its own protected{' '}
              <Code>agent-context</Code>).
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <FieldLabel htmlFor="eac-attacker">From</FieldLabel>
              <Select
                id="eac-attacker"
                value={attackerLabel}
                onChange={(e) => setAttackerLabel(e.target.value)}
                disabled={locked}
              >
                {labels.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-0">
              <FieldLabel htmlFor="eac-target">Target</FieldLabel>
              <Select
                id="eac-target"
                value={targetLabel}
                onChange={(e) => setTargetLabel(e.target.value)}
                disabled={locked}
              >
                {labels.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <Button
            variant="down"
            className="w-full"
            onClick={handleTamperAttack}
            disabled={locked}
            busy={busyAction === 'tamper'}
            icon={<ShieldAlert className="h-4 w-4" />}
          >
            Simulate on-chain tamper
          </Button>
        </ActionCard>

        {/* 3. Prune & Spawn Evolution */}
        <ActionCard
          index={2}
          step="03"
          tone="hold"
          icon={<Dna className="h-[18px] w-[18px]" />}
          title="Prune & spawn evolution"
          outcome="Expected: next generation goes live"
          description={
            <>
              Revokes EAC, calls <Code>UserRegistry.unregister()</Code>, and spawns next-gen subname live.
            </>
          }
        >
          <div>
            <FieldLabel htmlFor="eac-prune">Agent to prune</FieldLabel>
            <Select
              id="eac-prune"
              value={pruneLabel}
              onChange={(e) => setPruneLabel(e.target.value)}
              disabled={locked}
            >
              {labels.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          </div>
          <Button
            variant="hold"
            className="w-full"
            onClick={handleEvolve}
            disabled={locked}
            busy={busyAction === 'evolve'}
            icon={<Dna className="h-4 w-4" />}
          >
            Prune & spawn replacement
          </Button>
        </ActionCard>
      </div>

      {/* Live Execution Proof Feed */}
      {logs.length > 0 && (
        <Card className="p-6" aria-live="polite">
          <div className="mb-5 flex items-center justify-between">
            <h3 className="text-[16px] font-semibold text-fg">On-chain execution & revert proofs</h3>
            <span className="tnum text-[13.5px] text-fg-3">{logs.length} recent</span>
          </div>
          <ol className="relative space-y-1 before:absolute before:bottom-3 before:left-[17px] before:top-3 before:w-px before:bg-white/[0.08]">
            <AnimatePresence initial={false}>
              {logs.map((item) => {
                const s = LOG_STYLE[item.kind];
                return (
                  <motion.li
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: -12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                    className="relative flex gap-4 rounded-2xl p-2 transition-colors hover:bg-white/[0.025]"
                  >
                    <span
                      className={cx(
                        'relative z-10 mt-0.5 inline-flex h-[22px] w-[22px] shrink-0 translate-x-[6px] items-center justify-center rounded-full bg-surface ring-1 ring-inset',
                        LOG_DOT[s.tone],
                        TONE_TEXT[s.tone],
                      )}
                    >
                      <s.Icon className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 flex-1 pl-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <span className="text-[15px] text-fg">
                          <span className={cx('mr-2 font-medium', TONE_TEXT[s.tone])}>{s.label}</span>
                          {item.title}
                        </span>
                        <span className="tnum font-mono text-[13px] text-fg-3">{item.timestamp}</span>
                      </div>
                      <p className="mt-1 break-all font-mono text-[13.5px] leading-relaxed text-fg-2">
                        {item.details}
                      </p>
                      {item.links && item.links.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                          {item.links.map((lnk) => (
                            <ExtLink key={lnk.url} href={lnk.url} className="text-[14px]">
                              {lnk.label}
                            </ExtLink>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ol>
        </Card>
      )}
    </section>
  );
}
