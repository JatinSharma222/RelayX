import type { ReactNode } from "react";

import { Wordmark } from "@/components/brand";

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="grain grid h-full overflow-y-auto bg-chrome lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Brand panel — wide screens only */}
      <aside className="relative hidden overflow-hidden p-10 lg:flex lg:flex-col lg:justify-between">
        {/* Soft matte glow — diffused, no gloss */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-40 -left-40 size-[36rem] rounded-full bg-brand opacity-[0.16] blur-[120px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -bottom-48 size-[30rem] rounded-full bg-[#5B4BD6] opacity-[0.14] blur-[120px]"
        />

        <Wordmark className="relative" />

        <div className="relative max-w-md">
          <PreviewCard />
          <h2 className="mt-10 text-4xl leading-[1.1] font-semibold tracking-tight text-balance">
            Real-time conversations, <span className="text-brand">beautifully relayed.</span>
          </h2>
          <p className="mt-4 text-muted-foreground">
            Direct messages and servers with live presence, typing and delivery — all in one calm place.
          </p>
        </div>

        <p className="relative text-xs text-subtle-foreground">© {new Date().getFullYear()} RelayX</p>
      </aside>

      <main className="flex min-h-full flex-col p-4 sm:p-6 lg:p-3">
        <div className="flex flex-1 flex-col rounded-3xl bg-background px-6 py-8 sm:px-10 lg:border lg:border-border">
          <Wordmark className="lg:hidden" />
          <div className="m-auto w-full max-w-sm py-10">
            <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-2 text-muted-foreground">{subtitle}</p>
            <div className="mt-8">{children}</div>
            <div className="mt-8 text-sm text-muted-foreground">{footer}</div>
          </div>
        </div>
      </main>
    </div>
  );
}

/** Decorative glimpse of the product: a conversation with the Island above it. */
function PreviewCard() {
  return (
    <div aria-hidden="true" className="relative select-none">
      <div className="mx-auto mb-4 flex w-fit items-center gap-2.5 rounded-full border border-white/[0.06] bg-island py-1.5 pr-4 pl-1.5 text-sm text-island-foreground shadow-xl">
        <span className="grid size-7 place-items-center rounded-full bg-linear-to-br from-[#7C4DDB] to-[#4B3BB0] text-[11px] font-semibold text-white">
          MO
        </span>
        <span className="font-medium">Maya</span>
        <span className="text-island-muted">sent you a message</span>
      </div>

      <div className="space-y-2 rounded-3xl border border-border bg-background/80 p-5">
        <div className="flex items-end gap-2">
          <span className="size-7 shrink-0 rounded-full bg-linear-to-br from-[#7C4DDB] to-[#4B3BB0]" />
          <span className="rounded-[18px] rounded-bl-md bg-card px-3.5 py-2 text-sm">
            are we still on for tonight? 🎧
          </span>
        </div>
        <div className="flex justify-end">
          <span className="rounded-[18px] rounded-br-md bg-own-message px-3.5 py-2 text-sm">
            obviously. 8pm, the usual spot
          </span>
        </div>
        <div className="flex items-center gap-2 pt-1 pl-9 text-xs text-muted-foreground">
          <span className="flex gap-0.5">
            <span className="size-1.5 rounded-full bg-muted-foreground" />
            <span className="size-1.5 rounded-full bg-muted-foreground/70" />
            <span className="size-1.5 rounded-full bg-muted-foreground/40" />
          </span>
          Maya is typing…
        </div>
      </div>
    </div>
  );
}
