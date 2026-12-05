import { useId, type ComponentProps, type ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Label + shadcn Input + hint/error, wired up for screen readers. */
export function FormField({
  label,
  hint,
  error,
  trailing,
  ...inputProps
}: ComponentProps<typeof Input> & {
  label: string;
  hint?: string;
  error?: string;
  trailing?: ReactNode;
}) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error ?? hint;

  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between">
        <Label htmlFor={id}>{label}</Label>
        {trailing}
      </div>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        className="h-9 bg-background"
        {...inputProps}
      />
      {message && (
        <p
          id={messageId}
          className={error ? "text-[13px] text-destructive" : "text-[13px] text-subtle-foreground"}
        >
          {message}
        </p>
      )}
    </div>
  );
}
