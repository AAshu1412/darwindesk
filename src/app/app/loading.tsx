import { BrandMark } from '@/components/ui/Brand';

/** Instant route-transition state for /app (prefetched by every link to the desk). */
export default function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Opening the desk">
      <div className="flex flex-col items-center gap-5">
        <div className="animate-pulse-soft rounded-[22px] bg-white/[0.04] p-5 ring-1 ring-inset ring-white/10">
          <BrandMark className="h-10 w-10 gap-[4px]" />
        </div>
        <span className="text-[14px] text-fg-3">Opening the desk…</span>
      </div>
    </div>
  );
}
