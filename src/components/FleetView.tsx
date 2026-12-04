'use client';

import { Fingerprint, Layers, Lock, RefreshCw, TerminalSquare } from 'lucide-react';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import { SEPOLIA_ENSV2_ADDRESSES, sepoliaAddressUrl, sepoliaEnsExplorerUrl } from '@/lib/ens/addresses';
import { ActionConsole } from './ActionConsole';
import { AgentCard } from './AgentCard';
import {
  Button,
  Card,
  Code,
  CodeBlock,
  ExtLink,
  HashChip,
  Notice,
  Pill,
  Reveal,
  SectionTitle,
  Skeleton,
} from './ui/kit';
import { AnimatedNumber, HeroFigure, Meter, StatTile } from './ui/viz';

export function FleetView({
  snapshot,
  error,
  refreshing,
  onRefresh,
  focusAgent,
}: {
  snapshot: FleetSnapshot | null;
  error: string | null;
  refreshing: boolean;
  onRefresh: () => Promise<void>;
  focusAgent: string | null;
}) {
  const agents = snapshot?.agents ?? [];
  const total = agents.length;
  const verified = agents.filter((a) => a.ensip25?.verified).length;
  const locked = agents.filter((a) => !a.eacPermissions.canWriteProtectedIdentity).length;

  return (
    <div className="space-y-12">
      <SectionTitle
        size="lg"
        eyebrow="Phase 1 · ENSv2 + ENSIP-25/26/28/31 · Ethereum Sepolia"
        title="Agent Fleet"
        description={
          <>
            Hierarchical <Code>UserRegistry</Code> subnames, per-agent <Code>PermissionedResolver</Code>{' '}
            proxies with scoped EAC isolation, and 100% live resolution through Universal Resolver V2.
          </>
        }
        actions={
          <Button
            onClick={() => void onRefresh()}
            disabled={refreshing}
            busy={refreshing}
            icon={<RefreshCw className="h-4 w-4" />}
          >
            {refreshing ? 'Syncing Sepolia…' : 'Refresh live state'}
          </Button>
        }
      />

      {!snapshot && refreshing && (
        <div className="space-y-5" aria-busy="true" aria-label="Loading the live fleet from Sepolia">
          <Skeleton className="h-60 rounded-[28px]" />
          <Skeleton className="h-80 rounded-[28px]" />
          <div className="grid gap-5 md:grid-cols-2">
            <Skeleton className="h-72 rounded-[28px]" />
            <Skeleton className="h-72 rounded-[28px]" />
          </div>
        </div>
      )}

      {/* ── KPI band ─────────────────────────────────────────────────────── */}
      {snapshot && (
        <Reveal>
          <Card className="p-6 sm:p-9">
            <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr_1fr]">
              <HeroFigure
                label="Active agents on Sepolia"
                value={<AnimatedNumber value={total} format={(n) => Math.round(n).toString()} />}
                unit={total === 1 ? 'agent' : 'agents'}
                caption={
                  <span className="inline-flex items-center gap-2">
                    Discovery source <Pill tone="outline">{snapshot.discoverySource}</Pill>
                  </span>
                }
              />
              <StatTile
                icon={<Fingerprint className="h-3.5 w-3.5" />}
                label="ENSIP-25 verified"
                value={<AnimatedNumber value={verified} format={(n) => Math.round(n).toString()} />}
                unit={`of ${total}`}
                footer="ERC-8004 identity bound to each subname"
              >
                <Meter value={verified} max={Math.max(total, 1)} tone="up" label="ENSIP-25 verified share" thick />
              </StatTile>
              <StatTile
                icon={<Lock className="h-3.5 w-3.5" />}
                label="Identity locked by EAC"
                value={<AnimatedNumber value={locked} format={(n) => Math.round(n).toString()} />}
                unit={`of ${total}`}
                footer="Agents can write signal & PnL — never their own identity"
              >
                <Meter value={locked} max={Math.max(total, 1)} tone="up" label="Identity locked share" thick />
              </StatTile>
            </div>

            <div className="mt-9 grid gap-4 border-t border-white/[0.06] pt-6 sm:grid-cols-3">
              <div className="min-w-0">
                <div className="text-[13.5px] text-fg-3">Parent domain</div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="truncate text-[16px] font-medium text-fg">{snapshot.parentDomain}</span>
                  <ExtLink href={sepoliaEnsExplorerUrl(snapshot.parentDomain)} iconOnly />
                </div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13.5px] text-fg-3">
                  Subregistry (UserRegistry)
                  {snapshot.isCanonicalRegistry && (
                    <Pill tone="up" title="Verified via UniversalHelper.findCanonicalRegistry()">
                      Canonical
                    </Pill>
                  )}
                </div>
                <div className="mt-1.5">
                  {snapshot.userRegistryAddress ? (
                    <HashChip
                      value={snapshot.userRegistryAddress}
                      href={sepoliaAddressUrl(snapshot.userRegistryAddress)}
                      head={10}
                      tail={6}
                    />
                  ) : (
                    <span className="text-[14.5px] text-hold-text">Not attached yet</span>
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[13.5px] text-fg-3">Sepolia ETHRegistry (ENSv2)</div>
                <div className="mt-1.5">
                  <HashChip
                    value={SEPOLIA_ENSV2_ADDRESSES.ETHRegistry}
                    href={sepoliaAddressUrl(SEPOLIA_ENSV2_ADDRESSES.ETHRegistry)}
                    head={10}
                    tail={6}
                  />
                </div>
              </div>
            </div>
          </Card>
        </Reveal>
      )}

      {error && <Notice tone="down" title="Sepolia sync error">{error}</Notice>}

      {/* Uninitialized Onboarding Notice */}
      {snapshot && snapshot.discoverySource === 'uninitialized' && (
        <Notice
          tone="hold"
          icon={<TerminalSquare className="h-4 w-4" />}
          title={<>Sepolia fleet not bootstrapped yet for {snapshot.parentDomain}</>}
        >
          No <Code>UserRegistry</Code> subregistry is attached to <Code>{snapshot.parentDomain}</Code> on
          Sepolia yet. Run the bootstrap CLI to register the parent domain, deploy the subregistry &amp;
          per-agent resolvers, mint ERC-8004 identities, and configure EAC:
          <CodeBlock>
            {`pnpm ens:wallets\n# Fund DESK_OWNER with Sepolia ETH, populate .env.local\npnpm ens:bootstrap\npnpm ens:verify-eac`}
          </CodeBlock>
        </Notice>
      )}

      {/* Interactive EAC & Evolution Console */}
      {snapshot && total > 0 && <ActionConsole agents={snapshot.agents} onFleetMutated={onRefresh} />}

      {/* Agent Fleet Cards */}
      {snapshot && total > 0 && (
        <section className="space-y-6">
          <SectionTitle
            eyebrow={
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3 w-3" /> Universal Resolver V2 · live
              </span>
            }
            title={`Specialist agents (${total})`}
            actions={
              <span className="tnum text-[13.5px] text-fg-3">
                Synced {new Date(snapshot.fetchedAt).toLocaleTimeString()}
              </span>
            }
          />
          <div className="grid gap-5 md:grid-cols-2">
            {snapshot.agents.map((agent, i) => (
              <AgentCard
                key={agent.fullName}
                agent={agent}
                erc8004Registry={snapshot.erc8004RegistryAddress}
                index={i}
                focused={
                  !!focusAgent &&
                  (agent.label === focusAgent ||
                    agent.label.replace(/-v\d+$/, '') === focusAgent ||
                    agent.fullName === focusAgent)
                }
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
