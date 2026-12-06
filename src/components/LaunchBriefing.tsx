'use client';

import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, CheckCircle2, Layers, Loader2, ShieldCheck, Zap } from 'lucide-react';
import type { BloxchainTreasuryState } from '@/lib/bloxchain/operations';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import { shortHex } from './ui/format';
import { Ambient, BrandLink } from './ui/Brand';
import { Button, Card, Pill } from './ui/kit';
import type { UserProfile } from './UserProfileDrawer';

export const BRIEFING_DISMISSED_KEY = 'darwindesk.briefing.dismissed';

export function clearBriefingDismissal() {
  try {
    window.sessionStorage.removeItem(BRIEFING_DISMISSED_KEY);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

export interface PreloadedDeskData {
  fleet: FleetSnapshot | null;
  treasury: BloxchainTreasuryState | null;
  hedera: Record<string, unknown> | null;
  profile: UserProfile | null;
}

export function LaunchBriefing({
  onEnter,
}: {
  onEnter: (preloaded: PreloadedDeskData) => void;
}) {
  const [preloaded, setPreloaded] = useState<PreloadedDeskData>({
    fleet: null,
    treasury: null,
    hedera: null,
    profile: null,
  });
  const [syncing, setSyncing] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function preload() {
      const fetchJson = async <T,>(url: string): Promise<T | null> => {
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) return null;
          return (await res.json()) as T;
        } catch {
          return null;
        }
      };

      const fleetP = fetchJson<FleetSnapshot>('/api/ens/fleet').then((fleet) => {
        if (!cancelled && fleet) setPreloaded((prev) => ({ ...prev, fleet }));
        return fleet;
      });
      const treasuryP = fetchJson<BloxchainTreasuryState>('/api/bloxchain/state').then((treasury) => {
        if (!cancelled && treasury) setPreloaded((prev) => ({ ...prev, treasury }));
        return treasury;
      });
      const hederaP = fetchJson<Record<string, unknown>>('/api/hedera/state').then((hedera) => {
        if (!cancelled && hedera) setPreloaded((prev) => ({ ...prev, hedera }));
        return hedera;
      });
      const profileP = fetchJson<UserProfile>('/api/user/profile').then((profile) => {
        if (!cancelled && profile) setPreloaded((prev) => ({ ...prev, profile }));
        return profile;
      });

      await Promise.allSettled([fleetP, treasuryP, hederaP, profileP]);
      if (!cancelled) setSyncing(false);
    }
    void preload();
    return () => {
      cancelled = true;
    };
  }, []);

  function complete(waitBypassed: boolean) {
    if (syncing && !waitBypassed) return;
    try {
      window.sessionStorage.setItem(BRIEFING_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage failures.
    }
    onEnter(preloaded);
  }

  const walletHederaId = preloaded.profile?.hederaAccountId || '0.0.11755632';
  const walletEvm = preloaded.profile?.evmAddress
    ? shortHex(preloaded.profile.evmAddress, 6, 4)
    : '0xdC12…9745';

  return (
    <div className="relative flex min-h-screen flex-col justify-between px-5 py-8 sm:px-8">
      <Ambient />

      <div className="mx-auto flex w-full max-w-[920px] items-center justify-between">
        <BrandLink />
        <Pill tone={syncing ? 'neutral' : 'up'} dot pulse={syncing}>
          {syncing ? 'Syncing live Sepolia & Hedera state…' : 'Live chain state ready'}
        </Pill>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
        className="mx-auto my-10 w-full max-w-[920px]"
      >
        <Card className="p-7 sm:p-11">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="accent" dot>
              Demo Architecture Briefing
            </Pill>
            <span className="font-mono text-[12.5px] text-fg-3">
              Dual-Testnet Autonomous Desk
            </span>
          </div>

          <h1 className="mt-5 text-[2rem] font-semibold leading-[1.08] tracking-[-0.03em] text-fg sm:text-[2.75rem]">
            Zero-Friction Autonomous Demo · No MetaMask Required
          </h1>

          <p className="mt-5 text-[16px] leading-[1.65] text-fg-2">
            DarwinDesk executes real on-chain transactions across two separate testnets simultaneously
            — <strong className="font-medium text-fg">Ethereum Sepolia</strong> (ENSv2 identities +
            Bloxchain <code className="font-mono text-[14.5px] text-fg">BasicAccount</code> vault) and{' '}
            <strong className="font-medium text-fg">Hedera Testnet</strong> (Blocky402 x402 +
            SaucerSwap V1 + HCS). Instead of making judges switch networks, configure Hedera RPCs,
            claim dual-chain faucets, and sign 5+ MetaMask popups per round, the desk uses a dedicated
            pre-funded <code className="font-mono text-[14.5px] text-fg">USER_WALLET</code> (
            <span className="font-mono text-fg">{walletHederaId}</span> /{' '}
            <span className="font-mono text-fg">{walletEvm}</span>) alongside 4 isolated agent keys.
            Every single swap, vault hold, ENS record update, and Risk Agent settlement is 100% live
            on-chain and verifiable on Etherscan and HashScan.
          </p>

          <div className="mt-7 flex flex-wrap gap-2.5">
            <Pill tone="neutral" dot>
              <Layers className="h-3.5 w-3.5 text-fg-2" />
              Sepolia ENSv2 &amp; Bloxchain
            </Pill>
            <Pill tone="neutral" dot>
              <Zap className="h-3.5 w-3.5 text-fg-2" />
              Hedera x402, SaucerSwap &amp; HCS
            </Pill>
            <Pill tone="up" dot>
              <ShieldCheck className="h-3.5 w-3.5" />
              Pre-Funded USER_WALLET Active
            </Pill>
          </div>

          <div className="mt-9 flex flex-col gap-4 border-t border-white/[0.06] pt-7 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5 text-[14px] text-fg-2">
              {syncing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span>Preloading Sepolia &amp; Hedera state in background…</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-up-text" />
                  <span className="text-up-text">Live chain state ready</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                size="md"
                onClick={() => complete(true)}
              >
                Skip &amp; Enter Now
              </Button>
              <Button
                variant="primary"
                size="md"
                busy={syncing}
                disabled={syncing}
                onClick={() => complete(false)}
                icon={!syncing ? <ArrowRight className="h-4 w-4" /> : undefined}
              >
                {syncing ? 'Loading live state…' : 'Enter Trading Desk →'}
              </Button>
            </div>
          </div>
        </Card>
      </motion.div>

      <div className="mx-auto w-full max-w-[920px] text-center font-mono text-[12px] text-fg-3">
        No mock data · Real Sepolia &amp; Hedera Testnet receipts on every round
      </div>
    </div>
  );
}
