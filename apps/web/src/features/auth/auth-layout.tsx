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
    <div className="grid h-full overflow-y-auto lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel — wide screens only */}
      <aside className="relative hidden flex-col justify-between bg-sidebar p-10 lg:flex">
        <Wordmark />
        <div className="max-w-md">
          <p className="font-serif text-5xl leading-[1.05] tracking-tight text-balance">
            Conversations, relayed <em>quietly</em>.
          </p>
          <p className="mt-5 max-w-sm text-muted-foreground">
            Real-time messaging that stays out of the way — so the words are the loudest
            thing on the screen.
          </p>
        </div>
        <p className="text-xs text-subtle-foreground">© {new Date().getFullYear()} RelayX</p>
      </aside>

      <main className="flex min-h-full flex-col px-6 py-8 sm:px-10">
        <Wordmark className="lg:hidden" />
        <div className="m-auto w-full max-w-sm py-10">
          <h1 className="font-serif text-4xl font-normal tracking-tight">{title}</h1>
          <p className="mt-2 text-muted-foreground">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-8 text-sm text-muted-foreground">{footer}</div>
        </div>
      </main>
    </div>
  );
}
