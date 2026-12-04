'use client';

import {
  useCallback,
  useId,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Check, ChevronDown, Copy, Loader2 } from 'lucide-react';
import { shortHex } from './format';

/* ──────────────────────────────────────────────────────────────────────────
   DarwinDesk UI kit — glass surfaces, pill controls, quiet chrome.
   ────────────────────────────────────────────────────────────────────────── */

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export type Tone = 'up' | 'hold' | 'down' | 'neutral' | 'accent';

export const TONE_BG: Record<Tone, string> = {
  up: 'bg-up',
  hold: 'bg-hold',
  down: 'bg-down',
  neutral: 'bg-fg-2',
  accent: 'bg-accent',
};

export const TONE_TEXT: Record<Tone, string> = {
  up: 'text-up-text',
  hold: 'text-hold-text',
  down: 'text-down-text',
  neutral: 'text-fg-2',
  accent: 'text-accent',
};

/* ─── Surfaces ───────────────────────────────────────────────────────────── */

/**
 * Glass card with a cursor-following spotlight. The spotlight is pure CSS
 * (custom properties updated on pointer move) so it costs no React renders.
 */
export function Card({
  children,
  className,
  style,
  spotlight = true,
  as: Tag = 'section',
  id,
  ...aria
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  spotlight?: boolean;
  as?: 'section' | 'article' | 'div' | 'li';
  id?: string;
  [key: `aria-${string}`]: string | undefined;
}) {
  const ref = useRef<HTMLElement>(null);
  const onMove = useCallback((e: MouseEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, []);

  return (
    <Tag
      ref={(el: HTMLElement | null) => {
        ref.current = el;
      }}
      id={id}
      onMouseMove={spotlight ? onMove : undefined}
      style={style}
      className={cx(
        'group/card relative isolate overflow-hidden rounded-[28px] border border-white/[0.07] bg-surface/80 shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_30px_60px_-30px_rgb(0_0_0/0.6)] backdrop-blur-xl',
        className,
      )}
      {...aria}
    >
      {spotlight && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-500 group-hover/card:opacity-100"
          style={{
            background:
              'radial-gradient(520px circle at var(--mx, 50%) var(--my, 0%), rgb(255 255 255 / 0.055), transparent 45%)',
          }}
        />
      )}
      {children}
    </Tag>
  );
}

/** Inner well — a quieter surface nested inside a Card. */
export function Well({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-2xl border border-white/[0.05] bg-white/[0.025]', className)}>
      {children}
    </div>
  );
}

/* ─── Typography ─────────────────────────────────────────────────────────── */

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        'text-[12.5px] font-medium uppercase tracking-[0.14em] text-fg-3',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  eyebrow,
  title,
  description,
  actions,
  className,
  size = 'md',
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  size?: 'md' | 'lg';
}) {
  return (
    <div className={cx('flex flex-wrap items-end justify-between gap-x-8 gap-y-4', className)}>
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <Eyebrow className="mb-2">{eyebrow}</Eyebrow>}
        <h2
          className={cx(
            'font-semibold tracking-[-0.02em] text-fg',
            size === 'lg' ? 'text-3xl sm:text-[2.6rem] sm:leading-[1.05]' : 'text-xl sm:text-2xl',
          )}
        >
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-[15px] leading-relaxed text-fg-2">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[0.88em] text-fg">
      {children}
    </code>
  );
}

/* ─── Buttons ────────────────────────────────────────────────────────────── */

type ButtonVariant = 'primary' | 'secondary' | 'up' | 'down' | 'hold' | 'ghost';

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-fg text-canvas hover:bg-white shadow-[0_8px_30px_-8px_rgb(255_255_255/0.35)]',
  secondary: 'bg-white/[0.06] text-fg ring-1 ring-inset ring-white/10 hover:bg-white/[0.1]',
  up: 'bg-up text-white hover:brightness-110 shadow-[0_8px_30px_-10px_rgb(51_140_237/0.7)]',
  down: 'bg-down text-white hover:brightness-110 shadow-[0_8px_30px_-10px_rgb(232_85_125/0.7)]',
  hold: 'bg-hold text-black hover:brightness-110 shadow-[0_8px_30px_-10px_rgb(210_142_5/0.7)]',
  ghost: 'text-fg-2 hover:text-fg hover:bg-white/[0.06]',
};

const BUTTON_SIZE = {
  sm: 'min-h-8 px-3.5 py-1.5 text-[13px] gap-1.5',
  md: 'min-h-10 px-5 py-2 text-[14.5px] gap-2',
  lg: 'min-h-13 px-7 py-3 text-[16px] gap-2.5',
} as const;

export function Button({
  variant = 'secondary',
  size = 'md',
  busy = false,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: keyof typeof BUTTON_SIZE;
  busy?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      aria-busy={busy || undefined}
      className={cx(
        'relative inline-flex select-none items-center justify-center overflow-hidden rounded-full text-center font-medium leading-tight tracking-[-0.005em]',
        'transition-[transform,background-color,filter,box-shadow,color] duration-300 ease-out-expo',
        'enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none',
        BUTTON_VARIANT[variant],
        BUTTON_SIZE[size],
        className,
      )}
      {...rest}
    >
      {busy && (
        <span
          aria-hidden
          className="skeleton absolute inset-0 animate-shimmer opacity-60 mix-blend-overlay"
        />
      )}
      <span className="relative inline-flex min-w-0 items-center gap-[inherit]">
        {(busy || icon) && (
          <span className="inline-flex shrink-0">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
          </span>
        )}
        {children}
      </span>
    </button>
  );
}

/* ─── Segmented control (shared-layout indicator) ───────────────────────── */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  size = 'md',
  role = 'radiogroup',
  className,
  idPrefix,
}: {
  options: Array<{ value: T; label: ReactNode; hint?: string }>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel: string;
  size?: 'sm' | 'md';
  role?: 'radiogroup' | 'tablist';
  className?: string;
  idPrefix?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = options.findIndex((o) => o.value === value);
    let next = idx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    else return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cx(
        'relative inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-white/[0.05] p-1 ring-1 ring-inset ring-white/[0.07] no-scrollbar',
        className,
      )}
    >
      {options.map((opt, i) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            title={opt.hint}
            id={idPrefix ? `${idPrefix}-${opt.value}` : undefined}
            role={role === 'tablist' ? 'tab' : 'radio'}
            aria-selected={role === 'tablist' ? active : undefined}
            aria-checked={role === 'radiogroup' ? active : undefined}
            aria-controls={role === 'tablist' && idPrefix ? `${idPrefix}-panel` : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            className={cx(
              'relative z-0 inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-colors duration-300',
              size === 'sm' ? 'h-8 px-3.5 text-[13px]' : 'h-10 px-5 text-[14.5px]',
              active ? 'text-canvas' : 'text-fg-2 hover:text-fg',
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 -z-10 rounded-full bg-fg shadow-[0_4px_20px_-6px_rgb(255_255_255/0.5)]"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ─── Pills ──────────────────────────────────────────────────────────────── */

const PILL_TONE: Record<Tone | 'outline', string> = {
  up: 'bg-up/15 text-up-text ring-up/30',
  hold: 'bg-hold/15 text-hold-text ring-hold/30',
  down: 'bg-down/15 text-down-text ring-down/30',
  neutral: 'bg-white/[0.06] text-fg-2 ring-white/10',
  accent: 'bg-accent/15 text-accent ring-accent/30',
  outline: 'bg-transparent text-fg-2 ring-white/15',
};

export function Pill({
  tone = 'neutral',
  dot = false,
  pulse = false,
  className,
  children,
  title,
}: {
  tone?: Tone | 'outline';
  dot?: boolean;
  pulse?: boolean;
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12.5px] font-medium leading-none ring-1 ring-inset',
        PILL_TONE[tone],
        className,
      )}
    >
      {dot && (
        <span
          aria-hidden
          className={cx(
            'h-1.5 w-1.5 rounded-full',
            tone === 'outline' || tone === 'neutral' ? 'bg-fg-2' : TONE_BG[tone],
            pulse && 'animate-pulse-soft',
          )}
        />
      )}
      {children}
    </span>
  );
}

/* ─── Links & hashes ─────────────────────────────────────────────────────── */

export function ExtLink({
  className,
  children,
  iconOnly = false,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { iconOnly?: boolean }) {
  return (
    <a
      target="_blank"
      rel="noreferrer"
      aria-label={iconOnly ? 'Open in a new tab' : undefined}
      className={cx(
        'group/link inline-flex items-center gap-1 text-[14.5px] text-accent transition-colors hover:text-fg',
        className,
      )}
      {...rest}
    >
      {!iconOnly && <span>{children}</span>}
      <ArrowUpRight
        aria-hidden
        className="h-3.5 w-3.5 shrink-0 transition-transform duration-300 ease-out-expo group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5"
      />
    </a>
  );
}

/** Monospace hash/address chip: shortened, linkable, copyable. */
export function HashChip({
  value,
  href,
  label,
  head = 6,
  tail = 4,
  className,
}: {
  value: string;
  href?: string | null;
  label?: string;
  head?: number;
  tail?: number;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable — ignore */
    }
  }
  return (
    <span
      className={cx(
        'inline-flex max-w-full items-center gap-1 rounded-full bg-white/[0.05] py-0.5 pl-2.5 pr-1 font-mono text-[13px] text-fg-2 ring-1 ring-inset ring-white/[0.07]',
        className,
      )}
    >
      {label && <span className="text-fg-3">{label}</span>}
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          title={value}
          className="truncate text-fg transition-colors hover:text-accent"
        >
          {shortHex(value, head, tail)}
        </a>
      ) : (
        <span title={value} className="truncate text-fg">
          {shortHex(value, head, tail)}
        </span>
      )}
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={copied ? 'Copied' : `Copy ${value}`}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-white/10 hover:text-fg"
      >
        {copied ? <Check className="h-3 w-3 text-up-text" /> : <Copy className="h-3 w-3" />}
      </button>
    </span>
  );
}

/* ─── Form fields ────────────────────────────────────────────────────────── */

const FIELD =
  'h-11 w-full rounded-xl bg-white/[0.04] px-3.5 text-[14.5px] text-fg ring-1 ring-inset ring-white/[0.08] outline-none transition-[box-shadow,background-color] duration-200 placeholder:text-fg-3 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:ring-2 focus:ring-accent/70 disabled:opacity-50';

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(FIELD, 'select-chevron cursor-pointer', className)} {...rest}>
      {children}
    </select>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(FIELD, className)} {...rest} />;
}

export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[13.5px] font-medium text-fg-2">
      {children}
    </label>
  );
}

/* ─── Notices ────────────────────────────────────────────────────────────── */

export function Notice({
  tone,
  title,
  icon,
  children,
  className,
}: {
  tone: 'down' | 'hold' | 'up';
  title?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      role={tone === 'down' ? 'alert' : 'status'}
      className={cx(
        'flex gap-3.5 rounded-2xl p-4 ring-1 ring-inset',
        tone === 'down' && 'bg-down/[0.08] ring-down/25',
        tone === 'hold' && 'bg-hold/[0.08] ring-hold/25',
        tone === 'up' && 'bg-up/[0.08] ring-up/25',
        className,
      )}
    >
      {icon && <span className={cx('mt-0.5 shrink-0', TONE_TEXT[tone])}>{icon}</span>}
      <div className="min-w-0 flex-1 text-[14.5px] leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
        {title && <div className="font-medium text-fg">{title}</div>}
        {children && <div className={title ? 'mt-1' : undefined}>{children}</div>}
      </div>
    </motion.div>
  );
}

export function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="mt-3 overflow-x-auto rounded-xl bg-black/50 p-4 font-mono text-[13.5px] leading-relaxed text-fg ring-1 ring-inset ring-white/[0.06]">
      {children}
    </pre>
  );
}

/* ─── Disclosure ─────────────────────────────────────────────────────────── */

export function Disclosure({
  label,
  children,
  defaultOpen = false,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="group/disc flex w-full items-center justify-between gap-3 py-2 text-[14px] font-medium text-fg-2 transition-colors hover:text-fg"
      >
        {label}
        <ChevronDown
          aria-hidden
          className={cx(
            'h-4 w-4 transition-transform duration-500 ease-out-expo',
            open && 'rotate-180',
          )}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={id}
            key="content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="pt-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ─── Motion helpers ─────────────────────────────────────────────────────── */

/** Fade-and-rise on first scroll into view. */
export function Reveal({
  children,
  delay = 0,
  className,
  y = 18,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.8, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('skeleton block animate-shimmer rounded-lg', className)} />;
}
