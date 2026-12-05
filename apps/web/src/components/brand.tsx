import { cn } from "@/lib/utils";

/** RelayX app icon: a message glyph on a rounded square. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <rect width="32" height="32" rx="7.5" className="fill-primary" />
      <path
        d="M9 11.5a3.5 3.5 0 0 1 3.5-3.5h7A3.5 3.5 0 0 1 23 11.5v5a3.5 3.5 0 0 1-3.5 3.5H15l-4.2 3.4c-.5.4-1.3 0-1.3-.6V20.4A3.5 3.5 0 0 1 9 17V11.5Z"
        fill="#fff"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <BrandMark className="size-7" />
      <span className="text-[17px] font-semibold tracking-tight">RelayX</span>
    </span>
  );
}
