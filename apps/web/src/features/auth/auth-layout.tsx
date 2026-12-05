import type { ReactNode } from "react";

import { BrandMark } from "@/components/brand";

/** A single rounded panel in the dark frame — app icon, title, form. */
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
    <div className="h-full overflow-y-auto bg-chrome">
      <div className="min-h-full p-1.5">
        <main className="flex min-h-[calc(100dvh-0.75rem)] flex-col items-center justify-center rounded-[28px] bg-background px-5 py-12">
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
