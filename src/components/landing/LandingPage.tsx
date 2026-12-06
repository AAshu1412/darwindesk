'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  AnimatePresence,
  motion,
  useInView,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowRightLeft,
  Ban,
  Check,
  Clock,
  Coins,
  Dna,
  FileCheck2,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { clearBriefingDismissal } from '../LaunchBriefing';
import { Ambient, BrandLink, BrandMark } from '../ui/Brand';
import { cx } from '../ui/kit';
import { Glyph, type GlyphKind } from '../ui/viz';
import {
  CountUp,
  MagneticLink,
  MaskedHeadline,
  ScrollRevealText,
  SmoothScroll,
  TiltCard,
} from './primitives';

const EASE = [0.16, 1, 0.3, 1] as const;

const AGENTS: Array<{
  key: string;
  shape: GlyphKind;
  brand: string;
  title: string;
  style: string;
  brief: string;
}> = [
  {
    key: 'regime',
    shape: 'circle',
    brand: 'bg-bau-blue',
    title: 'Market Regime Analyst',
    style: 'Regime, liquidity & 24h flows',
    brief: 'Classifies the regime (risk-on, risk-off, chop) from BTC/ETH liquidity, flows and headlines. Holds zero treasury roles.',
  },
  {
    key: 'momentum',
    shape: 'triangle',
    brand: 'bg-bau-yellow',
    title: 'Momentum Alpha',
    style: 'Breakout & liquidity flows',
    brief: 'Measures trend strength, volume confirmation and SaucerSwap liquidity.',
  },
  {
    key: 'contrarian',
    shape: 'square',
    brand: 'bg-bau-red',
    title: 'Contrarian Revert',
    style: 'Crowding & mean-reversion',
    brief: 'Challenges crowded positioning and hype, proposing disciplined counter-views.',
  },
  {
    key: 'risk',
    shape: 'half',
    brand: 'bg-fg',
    title: 'Risk Guardian',
    style: 'Volatility & treasury caps',
    brief: 'Weighs volatility and slippage, and holds any size that breaks institutional caps.',
  },
];

/* ═══ Navigation ════════════════════════════════════════════════════════ */

function Nav() {
  const { scrollY, scrollYProgress } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, 'change', (v) => setScrolled(v > 24));
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });

  return (
    <header
      className={cx(
        'fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-500',
        scrolled
          ? 'border-b border-white/[0.06] bg-canvas/70 backdrop-blur-2xl backdrop-saturate-150'
          : 'border-b border-transparent',
      )}
    >
      <motion.div
        aria-hidden
        style={{ scaleX: progress }}
        className="absolute inset-x-0 top-0 h-[2px] origin-left bg-gradient-to-r from-bau-blue via-bau-yellow to-bau-red"
      />
      <nav className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-5 sm:px-8" aria-label="Main">
        <BrandLink />
        <div className="hidden items-center gap-8 text-[14.5px] text-fg-2 md:flex">
          <a href="#how" className="transition-colors hover:text-fg">
            How it works
          </a>
          <a href="#agents" className="transition-colors hover:text-fg">
            Agents
          </a>
          <a href="#guardrails" className="transition-colors hover:text-fg">
            Guardrails
          </a>
          <a href="#evolution" className="transition-colors hover:text-fg">
            Evolution
          </a>
        </div>
        <Link
          href="/app"
          onClick={clearBriefingDismissal}
          className="group/cta inline-flex items-center gap-1.5 rounded-full bg-fg px-4 py-2 text-[14.5px] font-medium text-canvas transition-[background-color,transform] duration-300 hover:bg-white active:scale-[0.97]"
        >
          Launch desk
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover/cta:translate-x-0.5" />
        </Link>
      </nav>
    </header>
  );
}

/* ═══ Hero ══════════════════════════════════════════════════════════════ */

function Orbit() {
  const positions = [0, 90, 180, 270];
  return (
    <div className="relative mx-auto aspect-square w-[min(84vw,440px)]" aria-hidden>
      {/* rings */}
      <div className="absolute inset-0 rounded-full border border-white/[0.07]" />
      <div className="absolute inset-[14%] rounded-full border border-white/[0.06]" />
      <div className="absolute inset-[30%] rounded-full border border-white/[0.05]" />
      {/* glow core */}
      <div className="absolute inset-[34%] rounded-full bg-[radial-gradient(circle,rgb(47_91_255/0.45),transparent_70%)] blur-2xl" />
      <div className="absolute inset-0 flex items-center justify-center">
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 1.4, delay: 0.6, ease: EASE }}
          className="rounded-[28px] bg-white/[0.04] p-6 ring-1 ring-inset ring-white/10 backdrop-blur-xl"
        >
          <BrandMark className="h-14 w-14 gap-[5px]" />
        </motion.div>
      </div>
      {/* orbiting agents */}
      <motion.div
        className="absolute inset-[7%]"
        animate={{ rotate: 360 }}
        transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
      >
        {positions.map((deg, i) => {
          const agent = AGENTS[i];
          return (
            <div
              key={agent.key}
              className="absolute left-1/2 top-1/2 h-0 w-0"
              style={{ transform: `rotate(${deg}deg) translateY(calc(-1 * min(39vw, 204px)))` }}
            >
              <motion.div
                className="-translate-x-1/2 -translate-y-1/2"
                style={{ rotate: -deg }}
                initial={{ opacity: 0, scale: 0.4 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 1, delay: 0.9 + i * 0.12, ease: EASE }}
              >
                <motion.div
                  animate={{ rotate: -360 }}
                  transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
                  className="flex h-14 w-14 items-center justify-center rounded-2xl bg-surface/90 ring-1 ring-inset ring-white/10 shadow-[0_20px_40px_-20px_rgb(0_0_0/0.8)]"
                >
                  <Glyph kind={agent.shape} fillClass={agent.brand} className="h-6 w-6" />
                </motion.div>
              </motion.div>
            </div>
          );
        })}
      </motion.div>
    </div>
  );
}

function Hero() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const visualY = useTransform(scrollYProgress, [0, 1], ['0%', '30%']);
  const visualScale = useTransform(scrollYProgress, [0, 1], [1, 0.82]);
  const fade = useTransform(scrollYProgress, [0, 0.8], [1, 0]);

  // Mouse parallax for the floating primitives
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 40, damping: 18 });
  const sy = useSpring(my, { stiffness: 40, damping: 18 });
  const p1x = useTransform(sx, (v) => v * 30);
  const p1y = useTransform(sy, (v) => v * 30);
  const p2x = useTransform(sx, (v) => v * -45);
  const p2y = useTransform(sy, (v) => v * -45);
  const p3x = useTransform(sx, (v) => v * 20);
  const p3y = useTransform(sy, (v) => v * -25);

  return (
    <section
      ref={ref}
      onMouseMove={(e) => {
        mx.set(e.clientX / window.innerWidth - 0.5);
        my.set(e.clientY / window.innerHeight - 0.5);
      }}
      className="relative isolate flex min-h-[100svh] items-center overflow-hidden pb-20 pt-28"
    >
      <div
        aria-hidden
        className="hairline-grid absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]"
      />
      {/* floating primitives */}
      <motion.span
        aria-hidden
        style={{ x: p1x, y: p1y }}
        className="absolute bottom-[12%] left-[44%] -z-10 hidden md:block h-16 w-16 rounded-full bg-bau-blue/80"
      />
      <motion.span
        aria-hidden
        style={{ x: p2x, y: p2y }}
        className="absolute bottom-[14%] right-[8%] -z-10 hidden md:block h-20 w-20 rotate-12 rounded-[18%] bg-bau-red/80"
      />
      <motion.span
        aria-hidden
        style={{ x: p3x, y: p3y }}
        className="absolute right-[26%] top-[16%] -z-10 hidden md:block h-14 w-16 bg-bau-yellow/80 [clip-path:polygon(50%_0,100%_100%,0_100%)]"
      />

      <motion.div
        style={{ opacity: fade }}
        className="mx-auto grid w-full max-w-[1320px] items-center gap-14 px-5 sm:px-8 lg:grid-cols-[1.3fr_1fr]"
      >
        <div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: EASE }}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.05] py-1.5 pl-2 pr-3.5 text-[14px] text-fg-2 ring-1 ring-inset ring-white/10 backdrop-blur"
          >
            <span className="relative inline-flex h-2 w-2">
              <span className="absolute inset-0 animate-ping rounded-full bg-up opacity-70" />
              <span className="relative h-2 w-2 rounded-full bg-up" />
            </span>
            Live on Hedera Testnet &amp; Ethereum Sepolia
          </motion.div>

          <MaskedHeadline
            delay={0.15}
            className="mt-7 text-[clamp(2.75rem,5.8vw,6.25rem)] font-semibold leading-[0.98] tracking-[-0.05em] text-fg"
            lines={[
              { text: 'Four agents.' },
              { text: 'One desk.' },
              {
                text: 'Every trade proven.',
                className:
                  'bg-[linear-gradient(100deg,#7ea2ff_0%,#f5f5f7_45%,#ffc07a_100%)] bg-clip-text text-transparent',
              },
            ]}
          />

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.9, ease: EASE }}
            className="mt-8 max-w-xl text-[17px] leading-relaxed text-fg-2 sm:text-[19px]"
          >
            DarwinDesk is an autonomous DeFi desk where AI agents pay for their own intelligence, debate in
            the open, trade inside on-chain guardrails — and get replaced when they underperform.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 1.05, ease: EASE }}
            className="mt-10 flex flex-wrap items-center gap-4"
          >
            <MagneticLink
              href="/app"
              onClick={clearBriefingDismissal}
              className="group/cta inline-flex h-14 items-center gap-2.5 rounded-full bg-fg px-8 text-[16px] font-medium text-canvas shadow-[0_10px_40px_-10px_rgb(255_255_255/0.45)] transition-colors hover:bg-white"
            >
              Launch the desk
              <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover/cta:translate-x-1" />
            </MagneticLink>
            <a
              href="#how"
              className="inline-flex h-14 items-center gap-2 rounded-full px-6 text-[16px] font-medium text-fg ring-1 ring-inset ring-white/15 transition-colors hover:bg-white/[0.06]"
            >
              How a round works
            </a>
          </motion.div>
          <p className="mt-5 text-[14px] text-fg-3">No wallet needed · agents sign with scoped testnet keys</p>
        </div>

        <motion.div style={{ y: visualY, scale: visualScale }}>
          <Orbit />
        </motion.div>
      </motion.div>

      <motion.a
        href="#manifesto"
        aria-label="Scroll to learn more"
        style={{ opacity: fade }}
        className="absolute bottom-8 left-1/2 inline-flex h-11 w-11 -translate-x-1/2 items-center justify-center rounded-full text-fg-3 ring-1 ring-inset ring-white/10 transition-colors hover:text-fg"
      >
        <motion.span animate={{ y: [0, 4, 0] }} transition={{ duration: 1.8, repeat: Infinity }}>
          <ArrowDown className="h-4 w-4" />
        </motion.span>
      </motion.a>
    </section>
  );
}

/* ═══ Protocol marquee ══════════════════════════════════════════════════ */

const PROTOCOLS = ['Hedera Hashgraph', 'ENSv2', 'Bloxchain', 'SaucerSwap', 'Blocky402 · x402', 'Consensus Service', 'ERC-8004', 'EIP-712'];

function ProtocolMarquee() {
  return (
    <section aria-label="Built on" className="marquee relative border-y border-white/[0.06] py-8">
      <div className="overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_10%,black_90%,transparent)]">
        <div className="marquee-track flex w-max animate-marquee items-center">
          {[0, 1].map((copy) => (
            <ul key={copy} aria-hidden={copy === 1 || undefined} className="flex items-center">
              {PROTOCOLS.map((p, i) => (
                <li key={p} className="flex items-center whitespace-nowrap px-8 text-[clamp(1.25rem,2.4vw,2rem)] font-medium tracking-[-0.03em] text-fg-3">
                  <Glyph
                    kind={(['circle', 'triangle', 'square', 'half'] as GlyphKind[])[i % 4]}
                    fillClass="bg-white/20"
                    className="mr-8 h-3 w-3"
                  />
                  {p}
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══ Manifesto ═════════════════════════════════════════════════════════ */

function Manifesto() {
  return (
    <section id="manifesto" className="mx-auto max-w-[1100px] px-5 py-32 sm:px-8 sm:py-44">
      <div className="mb-8 text-[14.5px] font-medium text-fg-3">The idea</div>
      <ScrollRevealText
        className="text-[clamp(1.75rem,3.9vw,3.25rem)] font-semibold leading-[1.15] tracking-[-0.035em] text-fg"
        text="Most trading bots are black boxes. DarwinDesk is the opposite: four specialist agents with on-chain identities, a treasury they cannot drain, and a public receipt for every decision. The weakest is pruned. A new generation takes its seat."
      />
    </section>
  );
}

/* ═══ How a round works (sticky scrollytelling) ═════════════════════════ */

const STEPS: Array<{ title: string; kicker: string; body: string; icon: ReactNode }> = [
  {
    kicker: 'Pay',
    title: 'Agents buy their own intelligence.',
    body: 'Each round starts with an HTTP 402 paywall. The desk settles 0.001 HBAR through the Blocky402 x402 facilitator on Hedera before any data flows.',
    icon: <Coins className="h-5 w-5" />,
  },
  {
    kicker: 'Debate',
    title: 'Four strategies argue in the open.',
    body: 'Regime, Momentum, Contrarian and Risk each read live prices, volatility and headlines, then vote BUY, HOLD or SELL with a confidence and a proposed size.',
    icon: <Users className="h-5 w-5" />,
  },
  {
    kicker: 'Guard',
    title: 'Policy decides — not the model.',
    body: 'A Bloxchain BasicAccount on Sepolia enforces EIP-712 risk cosigning, a target allowlist and a 24-hour timelock. Oversized trades are held. Rogue calls revert.',
    icon: <ShieldCheck className="h-5 w-5" />,
  },
  {
    kicker: 'Execute',
    title: 'Trade, then publish the signal.',
    body: 'Approved trades swap on SaucerSwap. The winning agent writes its new signal to its own ENSv2 PermissionedResolver — and only its own.',
    icon: <ArrowRightLeft className="h-5 w-5" />,
  },
  {
    kicker: 'Prove',
    title: 'Every decision is anchored.',
    body: 'The round’s decision bundle is written to the Hedera Consensus Service. Five steps, five verifiable receipts.',
    icon: <FileCheck2 className="h-5 w-5" />,
  },
];

function StepVisual({ index }: { index: number }) {
  const shell = 'relative flex h-full w-full flex-col justify-center gap-4 p-5 sm:p-10';
  if (index === 0)
    return (
      <div className={shell}>
        <div className="rounded-2xl bg-white/[0.04] p-5 ring-1 ring-inset ring-white/10 font-mono text-[14.5px]">
          <div className="text-fg-3">GET /api/intel/signal</div>
          <div className="mt-2 flex items-center gap-2 text-hold-text">
            <span className="rounded-md bg-hold/15 px-1.5 py-0.5">402</span> Payment required
          </div>
        </div>
        <motion.div
          initial={{ x: -30, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.2, ease: EASE }}
          className="flex items-center justify-center gap-3 py-2"
        >
          <span className="rounded-full bg-bau-yellow px-4 py-2 text-[16px] font-semibold text-black">0.001 ℏ</span>
          <ArrowRight className="h-5 w-5 text-fg-3" />
          <span className="text-[14.5px] text-fg-2">Blocky402 facilitator</span>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.5, ease: EASE }}
          className="rounded-2xl bg-white/[0.04] p-5 ring-1 ring-inset ring-white/10 font-mono text-[14.5px]"
        >
          <div className="flex items-center gap-2 text-up-text">
            <span className="rounded-md bg-up/15 px-1.5 py-0.5">200</span> Market intelligence delivered
          </div>
        </motion.div>
      </div>
    );
  if (index === 1)
    return (
      <div className={cx(shell, 'gap-3')}>
        {AGENTS.map((a, i) => (
          <motion.div
            key={a.key}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.7, delay: i * 0.1, ease: EASE }}
            className="flex items-center gap-4 rounded-2xl bg-white/[0.04] p-3.5 ring-1 ring-inset ring-white/10"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface ring-1 ring-inset ring-white/10">
              <Glyph kind={a.shape} fillClass={a.brand} className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-medium text-fg">{a.title}</div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                <motion.div
                  className="h-full rounded-full bg-white/50"
                  initial={{ width: 0 }}
                  animate={{ width: ['20%', '85%', '55%'] }}
                  transition={{ duration: 2.6, delay: 0.3 + i * 0.15, ease: 'easeInOut' }}
                />
              </div>
            </div>
          </motion.div>
        ))}
        <div className="pt-1 text-center text-[13.5px] text-fg-3">Illustration — live confidence appears in the desk</div>
      </div>
    );
  if (index === 2)
    return (
      <div className={cx(shell, 'gap-3')}>
        {[
          { icon: <Check className="h-4 w-4" />, label: 'Allowed', note: 'Cosigned & whitelisted', tone: 'bg-up/15 text-up-text ring-up/30' },
          { icon: <Clock className="h-4 w-4" />, label: 'Held 24h', note: 'Oversized — timelock review', tone: 'bg-hold/15 text-hold-text ring-hold/30' },
          { icon: <Ban className="h-4 w-4" />, label: 'Reverted', note: 'Rogue target or caller', tone: 'bg-down/15 text-down-text ring-down/30' },
        ].map((lane, i) => (
          <motion.div
            key={lane.label}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, delay: i * 0.12, ease: EASE }}
            className={cx('flex items-center gap-4 rounded-2xl p-5 ring-1 ring-inset', lane.tone)}
          >
            {lane.icon}
            <div>
              <div className="text-[17px] font-semibold">{lane.label}</div>
              <div className="text-[14px] text-fg-2">{lane.note}</div>
            </div>
          </motion.div>
        ))}
      </div>
    );
  if (index === 3)
    return (
      <div className={shell}>
        <div className="flex items-center justify-center gap-5">
          <motion.div
            initial={{ x: 20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ duration: 0.8, ease: EASE }}
            className="rounded-3xl bg-white/[0.04] px-6 py-5 text-center ring-1 ring-inset ring-white/10"
          >
            <div className="text-[13.5px] text-fg-3">Pay</div>
            <div className="mt-1 text-[26px] font-semibold tracking-[-0.03em]">HBAR</div>
          </motion.div>
          <motion.div animate={{ rotate: [0, 180] }} transition={{ duration: 1.2, delay: 0.3, ease: EASE }}>
            <ArrowRightLeft className="h-6 w-6 text-fg-2" />
          </motion.div>
          <motion.div
            initial={{ x: -20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ duration: 0.8, ease: EASE }}
            className="rounded-3xl bg-white/[0.04] px-6 py-5 text-center ring-1 ring-inset ring-white/10"
          >
            <div className="text-[13.5px] text-fg-3">Receive</div>
            <div className="mt-1 text-[26px] font-semibold tracking-[-0.03em]">SAUCE</div>
          </motion.div>
        </div>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.5, ease: EASE }}
          className="rounded-2xl bg-white/[0.04] p-5 font-mono text-[14px] ring-1 ring-inset ring-white/10"
        >
          <div className="text-fg-3">setText(&quot;darwindesk.signal&quot;, …)</div>
          <div className="mt-1.5 text-fg">regime.darwindesk.eth · own resolver only</div>
        </motion.div>
      </div>
    );
  return (
    <div className={cx(shell, 'gap-2.5')}>
      {['x402 payment', 'SaucerSwap swap', 'Bloxchain policy', 'ENSv2 signal', 'HCS audit record'].map((r, i) => (
        <motion.div
          key={r}
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: i * 0.12, ease: EASE }}
          className="flex items-center justify-between rounded-2xl bg-white/[0.04] px-5 py-3.5 ring-1 ring-inset ring-white/10"
        >
          <span className="flex items-center gap-3 text-[15px] text-fg">
            <span className="tnum text-[13.5px] text-fg-3">0{i + 1}</span>
            {r}
          </span>
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-up/15 text-up-text ring-1 ring-inset ring-up/30">
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
          </span>
        </motion.div>
      ))}
    </div>
  );
}

function StepText({
  index,
  step,
  onActive,
}: {
  index: number;
  step: (typeof STEPS)[number];
  onActive: (i: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: '-45% 0px -45% 0px' });
  useEffect(() => {
    if (inView) onActive(index);
  }, [inView, index, onActive]);
  return (
    <div ref={ref} className="flex min-h-[70vh] flex-col justify-center py-12 lg:min-h-[85vh]">
      <motion.div
        animate={{ opacity: inView ? 1 : 0.25 }}
        transition={{ duration: 0.5 }}
        className="max-w-md"
      >
        <div className="flex items-center gap-3 text-[14.5px] font-medium text-fg-2">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-white/[0.05] text-fg ring-1 ring-inset ring-white/10">
            {step.icon}
          </span>
          <span className="tnum">0{index + 1}</span>
          <span className="text-fg-3">/</span>
          {step.kicker}
        </div>
        <h3 className="mt-6 text-[clamp(1.75rem,3.2vw,2.75rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-fg">
          {step.title}
        </h3>
        <p className="mt-5 text-[17px] leading-relaxed text-fg-2">{step.body}</p>
        {/* inline visual on small screens */}
        <div className="mt-8 overflow-hidden rounded-[28px] bg-surface/80 ring-1 ring-inset ring-white/[0.07] lg:hidden">
          <StepVisual index={index} />
        </div>
      </motion.div>
    </div>
  );
}

function RoundStory() {
  const [active, setActive] = useState(0);
  return (
    <section id="how" className="relative mx-auto max-w-[1320px] px-5 sm:px-8">
      <div className="pt-12 text-center">
        <div className="text-[14.5px] font-medium text-fg-3">How a round works</div>
        <h2 className="mx-auto mt-4 max-w-3xl text-[clamp(2.25rem,5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-fg">
          Five steps. Five receipts.
        </h2>
      </div>
      <div className="grid gap-10 lg:grid-cols-2 lg:gap-20">
        <div className="hidden lg:block">
          <div className="sticky top-0 flex h-screen items-center">
            <div className="relative aspect-[4/5] w-full overflow-hidden rounded-[36px] bg-surface/80 ring-1 ring-inset ring-white/[0.07] shadow-[0_40px_120px_-40px_rgb(47_91_255/0.35)]">
              <div className="absolute left-8 top-7 flex items-center gap-2">
                {STEPS.map((_, i) => (
                  <span
                    key={i}
                    className={cx(
                      'h-1 rounded-full transition-all duration-500',
                      i === active ? 'w-8 bg-fg' : 'w-3 bg-white/20',
                    )}
                  />
                ))}
              </div>
              <div
                aria-hidden
                className="pointer-events-none absolute -bottom-8 right-6 select-none text-[11rem] font-semibold leading-none tracking-[-0.06em] text-white/[0.03]"
              >
                0{active + 1}
              </div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={active}
                  className="absolute inset-0 pt-10"
                  initial={{ opacity: 0, y: 24, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -16, filter: 'blur(8px)' }}
                  transition={{ duration: 0.55, ease: EASE }}
                >
                  <StepVisual index={active} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
        <div>
          {STEPS.map((step, i) => (
            <StepText key={step.kicker} index={i} step={step} onActive={setActive} />
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══ Agents ════════════════════════════════════════════════════════════ */

function AgentsShowcase() {
  return (
    <section id="agents" className="mx-auto max-w-[1320px] px-5 py-32 sm:px-8 sm:py-40">
      <div className="max-w-3xl">
        <div className="text-[14.5px] font-medium text-fg-3">The fleet</div>
        <h2 className="mt-4 text-[clamp(2.25rem,5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-fg">
          Four minds. Each with a name <span className="whitespace-nowrap">on-chain.</span>
        </h2>
        <p className="mt-6 text-[17px] leading-relaxed text-fg-2">
          Every agent is an ENSv2 subname with its own resolver, an ERC-8004 identity bound through ENSIP-25,
          and write access to exactly two records: its signal and its PnL.
        </p>
      </div>
      <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4" style={{ perspective: 1200 }}>
        {AGENTS.map((a, i) => (
          <motion.div
            key={a.key}
            initial={{ opacity: 0, y: 40 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }}
            transition={{ duration: 0.9, delay: i * 0.1, ease: EASE }}
          >
            <TiltCard className="h-full rounded-[28px]">
              <div className="flex h-full flex-col rounded-[28px] bg-surface/80 p-7 ring-1 ring-inset ring-white/[0.07]">
                <div className="flex h-36 items-center justify-center">
                  <motion.div
                    whileHover={{ rotate: a.shape === 'circle' ? 0 : 90, scale: 1.08 }}
                    transition={{ type: 'spring', stiffness: 200, damping: 14 }}
                  >
                    <Glyph kind={a.shape} fillClass={a.brand} className="h-20 w-20" />
                  </motion.div>
                </div>
                <div className="mt-6 font-mono text-[13.5px] text-fg-3">{a.key}.darwindesk.eth</div>
                <h3 className="mt-1.5 text-[20px] font-semibold tracking-[-0.025em] text-fg">{a.title}</h3>
                <div className="mt-0.5 text-[14.5px] text-fg-2">{a.style}</div>
                <p className="mt-4 text-[15px] leading-relaxed text-fg-2">{a.brief}</p>
              </div>
            </TiltCard>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

/* ═══ Guardrails in numbers ═════════════════════════════════════════════ */

function Guardrails() {
  const facts = [
    { value: 4, decimals: 0, suffix: '', label: 'Specialist agents', note: 'Each with a scoped testnet wallet' },
    { value: 5, decimals: 0, suffix: '', label: 'Receipts per round', note: 'x402 · swap · policy · ENS · HCS' },
    { value: 24, decimals: 0, suffix: 'h', label: 'Timelock review', note: 'For trades the risk agent holds' },
    { value: 0.001, decimals: 3, suffix: '', label: 'HBAR per signal', note: 'Paid through x402 before data flows' },
  ];
  const pillars = [
    { icon: <KeyRound className="h-5 w-5" />, title: 'EIP-712 cosigning', body: 'The risk officer signs; a separate broadcaster relays. No single key moves funds.' },
    { icon: <ShieldCheck className="h-5 w-5" />, title: 'Target allowlist', body: 'GuardController only lets the treasury call contracts it has explicitly approved.' },
    { icon: <Clock className="h-5 w-5" />, title: 'Timelock & veto', body: 'Sensitive trades wait 24 hours, during which the risk officer can cancel them.' },
  ];
  return (
    <section id="guardrails" className="relative border-y border-white/[0.06] bg-white/[0.015] py-32 sm:py-40">
      <div className="mx-auto max-w-[1320px] px-5 sm:px-8">
        <div className="max-w-3xl">
          <div className="text-[14.5px] font-medium text-fg-3">Guardrails</div>
          <h2 className="mt-4 text-[clamp(2.25rem,5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-fg">
            Autonomy, with a treasury it can&apos;t drain.
          </h2>
        </div>
        <dl className="mt-20 grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map((f, i) => (
            <motion.div
              key={f.label}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-80px' }}
              transition={{ duration: 0.9, delay: i * 0.1, ease: EASE }}
              className="border-t border-white/10 pt-6"
            >
              <dt className="text-[15px] font-medium text-fg">{f.label}</dt>
              <dd className="mt-3 bg-gradient-to-b from-white to-white/60 bg-clip-text text-[clamp(3.5rem,6vw,5.5rem)] font-semibold leading-none tracking-[-0.05em] text-transparent">
                <CountUp to={f.value} decimals={f.decimals} suffix={f.suffix} />
              </dd>
              <dd className="mt-3 text-[14.5px] text-fg-3">{f.note}</dd>
            </motion.div>
          ))}
        </dl>
        <div className="mt-24 grid gap-5 md:grid-cols-3">
          {pillars.map((p, i) => (
            <motion.div
              key={p.title}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-80px' }}
              transition={{ duration: 0.9, delay: i * 0.1, ease: EASE }}
              className="rounded-[28px] bg-surface/80 p-7 ring-1 ring-inset ring-white/[0.07]"
            >
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.05] text-fg ring-1 ring-inset ring-white/10">
                {p.icon}
              </span>
              <h3 className="mt-6 text-[18px] font-semibold tracking-[-0.02em] text-fg">{p.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-fg-2">{p.body}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══ Evolution ═════════════════════════════════════════════════════════ */

function Evolution() {
  return (
    <section id="evolution" className="mx-auto max-w-[1320px] px-5 py-32 sm:px-8 sm:py-40">
      <div className="grid items-center gap-16 lg:grid-cols-2">
        <div>
          <div className="text-[14.5px] font-medium text-fg-3">Evolution</div>
          <h2 className="mt-4 text-[clamp(2.25rem,5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-fg">
            Underperform, and you&apos;re replaced.{' '}
            <span className="whitespace-nowrap">On-chain.</span>
          </h2>
          <p className="mt-6 text-[17px] leading-relaxed text-fg-2">
            Pruning is a real transaction sequence: EAC is revoked, the subname is unregistered from the
            UserRegistry, and a next-generation agent is spawned with a fresh PermissionedResolver and ERC-8004
            identity — resolvable through Universal Resolver V2 the moment it lands.
          </p>
          <ul className="mt-8 space-y-3 text-[15px] text-fg-2">
            {['Revoke EAC roles', 'UserRegistry.unregister()', 'Deploy resolver & grant scoped EAC', 'Register gen-2 subname'].map(
              (s, i) => (
                <li key={s} className="flex items-center gap-3">
                  <span className="tnum inline-flex h-6 w-6 items-center justify-center rounded-full text-[12.5px] text-fg-3 ring-1 ring-inset ring-white/15">
                    {i + 1}
                  </span>
                  <span className={i === 1 ? 'font-mono text-[14.5px]' : undefined}>{s}</span>
                </li>
              ),
            )}
          </ul>
        </div>

        <div className="relative flex items-center justify-center gap-4 rounded-[36px] bg-surface/80 px-8 pb-20 pt-16 ring-1 ring-inset ring-white/[0.07] sm:gap-8 sm:px-14 sm:pb-24 sm:pt-20">
          <motion.div
            initial={{ opacity: 1 }}
            whileInView={{ opacity: [1, 1, 0.5], scale: [1, 1, 0.92] }}
            viewport={{ once: true, margin: '-100px' }}
            transition={{ duration: 2.2, times: [0, 0.5, 1], ease: EASE }}
            className="flex flex-col items-center text-center"
          >
            <span className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-white/[0.04] ring-1 ring-inset ring-white/10">
              <Glyph kind="triangle" fillClass="bg-bau-yellow" className="h-9 w-9" />
              <motion.span
                aria-hidden
                initial={{ scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={{ once: true, margin: '-100px' }}
                transition={{ duration: 0.6, delay: 1.2, ease: EASE }}
                className="absolute left-1/2 top-1/2 h-[2px] w-24 -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-down"
              />
            </span>
            <span className="mt-3 font-mono text-[13.5px] text-fg-2">momentum</span>
            <span className="text-[13px] text-fg-3">Gen 1 · pruned</span>
          </motion.div>

          <div className="flex flex-col items-center gap-1 text-fg-3">
            <Dna className="h-5 w-5" />
            <motion.span
              className="h-px w-10 origin-left bg-white/30 sm:w-16"
              initial={{ scaleX: 0 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true, margin: '-100px' }}
              transition={{ duration: 0.8, delay: 1.6, ease: EASE }}
            />
          </div>

          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, margin: '-100px' }}
            transition={{ duration: 0.9, delay: 2, ease: EASE }}
            className="flex flex-col items-center text-center"
          >
            <span className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-white/[0.06] ring-1 ring-inset ring-white/25 shadow-[0_0_60px_-10px_rgb(255_205_31/0.5)]">
              <Glyph kind="triangle" fillClass="bg-bau-yellow" className="h-9 w-9" />
            </span>
            <span className="mt-3 font-mono text-[13.5px] text-fg">momentum-v2</span>
            <span className="text-[13px] text-up-text">Gen 2 · live</span>
          </motion.div>

          <div className="absolute bottom-5 left-0 right-0 text-center text-[13px] text-fg-3">
            <Fingerprint className="mr-1 inline h-3 w-3" /> Illustration of the prune &amp; spawn flow
          </div>
        </div>
      </div>
    </section>
  );
}

/* ═══ Final CTA + footer ════════════════════════════════════════════════ */

function FinalCta() {
  return (
    <section className="relative isolate overflow-hidden px-5 py-40 text-center sm:px-8 sm:py-52">
      <div
        aria-hidden
        className="absolute left-1/2 top-1/2 -z-10 h-[60vh] w-[80vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse,rgb(47_91_255/0.28),transparent_65%)] blur-2xl"
      />
      <motion.h2
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-100px' }}
        transition={{ duration: 1, ease: EASE }}
        className="mx-auto max-w-4xl text-[clamp(2.75rem,7vw,6rem)] font-semibold leading-[0.98] tracking-[-0.055em] text-fg"
      >
        Run your first round.
      </motion.h2>
      <motion.p
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-100px' }}
        transition={{ duration: 1, delay: 0.1, ease: EASE }}
        className="mx-auto mt-6 max-w-lg text-[17px] leading-relaxed text-fg-2"
      >
        One click executes on Hedera Testnet and Ethereum Sepolia. No wallet, no setup.
      </motion.p>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-100px' }}
        transition={{ duration: 1, delay: 0.2, ease: EASE }}
        className="mt-12"
      >
        <MagneticLink
          href="/app"
          onClick={clearBriefingDismissal}
          className="group/cta inline-flex h-16 items-center gap-3 rounded-full bg-fg px-10 text-[17px] font-medium text-canvas shadow-[0_10px_60px_-10px_rgb(255_255_255/0.5)] transition-colors hover:bg-white"
        >
          Launch the desk
          <ArrowRight className="h-5 w-5 transition-transform duration-300 group-hover/cta:translate-x-1" />
        </MagneticLink>
      </motion.div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/[0.06]">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <BrandLink />
        <p className="text-[14px] text-fg-3">
          Evolutionary multi-agent DeFi desk · Hedera Testnet · ENSv2 &amp; Bloxchain on Sepolia
        </p>
        <Link
          href="/app"
          onClick={clearBriefingDismissal}
          className="text-[14.5px] text-fg-2 transition-colors hover:text-fg"
        >
          Open the desk →
        </Link>
      </div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <div className="relative">
      <SmoothScroll />
      <Ambient intensity="strong" />
      <Nav />
      <main>
        <Hero />
        <ProtocolMarquee />
        <Manifesto />
        <RoundStory />
        <AgentsShowcase />
        <Guardrails />
        <Evolution />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
