import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand";

/** Centered, single-column sign-in — app icon, title, form. */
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
    <div className="h-full overflow-y-auto bg-sidebar">
      <main className="flex min-h-full flex-col items-center justify-center px-5 py-12">
        <div className="w-full max-w-[22rem]">
          <div className="text-center">
            <BrandMark className="mx-auto size-16" />
            <h1 className="mt-5 text-[28px] leading-tight font-semibold">{title}</h1>
            <p className="mt-1.5 text-[15px] text-muted-foreground">{subtitle}</p>
          </div>

          <div className="mt-8 rounded-2xl border border-border bg-background p-6 shadow-sm">{children}</div>

          <div className="mt-6 text-center text-[13px] text-muted-foreground">{footer}</div>
        </div>
      </main>
    </div>
  );
}
