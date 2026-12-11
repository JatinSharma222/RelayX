import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { ChangePasswordSchema } from "@repo/shared";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentUser } from "@/features/auth/session";
import { api, ApiError } from "@/lib/api";
import { fieldErrorsFrom } from "@/lib/form";
import { useIslandStore } from "@/state/island";

import { FormField } from "./form-field";

const EMPTY = { currentPassword: "", newPassword: "", repeated: "" };
type Field = keyof typeof EMPTY;

const FRIENDLY_ERRORS: Partial<Record<Field, string>> = {
  currentPassword: "Enter your current password.",
  newPassword: "Use 8 to 128 characters.",
};

export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const me = useCurrentUser();
  const [values, setValues] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});

  const change = useMutation({
    mutationFn: api.changePassword,
    onSuccess: () => {
      onOpenChange(false);
      useIslandStore.getState().showFlash({ kind: "notice", text: "Password changed" });
    },
    onError: (error) => {
      if (error instanceof ApiError) setFieldErrors(error.fieldErrors);
    },
  });

  useEffect(() => {
    if (open) return;
    // Don't keep passwords around.
    setValues(EMPTY);
    setFieldErrors({});
    change.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = ChangePasswordSchema.safeParse(values);
    const errors: typeof fieldErrors = {};
    if (!parsed.success) {
      for (const field of Object.keys(fieldErrorsFrom(parsed.error)) as Field[]) errors[field] = FRIENDLY_ERRORS[field];
    }
    if (!errors.newPassword && values.repeated !== values.newPassword) errors.repeated = "The passwords don't match.";
    setFieldErrors(errors);
    if (parsed.success && !errors.repeated) change.mutate(parsed.data);
  }

  const field = (name: Field) => ({
    type: "password",
    name,
    value: values[name],
    error: fieldErrors[name],
    onChange: (event: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [name]: event.target.value }));
      setFieldErrors(({ [name]: _, ...rest }) => rest);
    },
  });

  const error = change.error instanceof ApiError ? change.error : null;
  const formError = error && Object.keys(error.fieldErrors).length === 0 ? error.message : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">Change password</DialogTitle>
          <DialogDescription>This also signs you out on all your other devices.</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={onSubmit} className="grid gap-4">
          {formError && (
            <Alert variant="destructive" aria-live="polite">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          {/* Tells password managers whose password this is. */}
          <input type="text" name="username" autoComplete="username" value={me.username} readOnly hidden />
          <FormField label="Current password" autoComplete="current-password" autoFocus {...field("currentPassword")} />
          <FormField
            label="New password"
            autoComplete="new-password"
            hint="At least 8 characters."
            {...field("newPassword")}
          />
          <FormField label="New password again" autoComplete="new-password" {...field("repeated")} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={change.isPending}>
              {change.isPending && <Spinner />}
              Change password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
