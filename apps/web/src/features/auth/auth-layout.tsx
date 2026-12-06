import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand";

/** A single glass panel on the backdrop — app icon, title, form. */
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
    <div className="h-full overflow-y-auto">
      <div className="min-h-full p-2">
        <main className="flex min-h-[calc(100dvh-1rem)] flex-col items-center justify-center rounded-[28px] bg-glass px-5 py-12 ring-1 ring-glass-ring backdrop-blur-2xl backdrop-saturate-150">
          <div className="w-full max-w-[22rem]">
            <BrandMark className="size-14" />
            <h1 className="mt-6 text-[32px] leading-tight font-bold tracking-tight">{title}</h1>
            <p className="mt-1.5 text-[15px] text-muted-foreground">{subtitle}</p>

            <div className="mt-8">{children}</div>

            <div className="mt-8 text-[14px] text-muted-foreground">{footer}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
