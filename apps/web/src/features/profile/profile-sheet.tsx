import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { UpdateProfileSchema } from "@repo/shared";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/user-avatar";
import { FormField } from "@/features/auth/form-field";
import { meQueryKey, useCurrentUser } from "@/features/auth/session";
import { api, ApiError } from "@/lib/api";
import { fieldErrorsFrom } from "@/lib/form";

const BIO_MAX = 160;

export function ProfileSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const me = useCurrentUser();
  const queryClient = useQueryClient();

  const [values, setValues] = useState({ displayName: "", bio: "", avatarUrl: "" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setValues({ displayName: me.displayName, bio: me.bio ?? "", avatarUrl: me.avatarUrl ?? "" });
    setFieldErrors({});
  }, [open, me]);

  const save = useMutation({
    mutationFn: api.updateProfile,
    onSuccess: (user) => {
      queryClient.setQueryData(meQueryKey, { ...me, ...user });
      onOpenChange(false);
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();

    const parsed = UpdateProfileSchema.safeParse({
      displayName: values.displayName.trim(),
      bio: values.bio.trim() || null,
      avatarUrl: values.avatarUrl.trim() || null,
    });

    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }

    save.mutate(parsed.data);
  }

  const preview = { id: me.id, displayName: values.displayName || me.displayName, avatarUrl: values.avatarUrl || null };
  const error = save.error instanceof ApiError ? save.error.message : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full bg-sidebar sm:max-w-md max-md:bg-background max-md:pt-safe-top max-md:pb-safe-bottom max-md:data-[side=right]:w-full max-md:data-[side=right]:max-w-none">
        <form onSubmit={onSubmit} noValidate className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle className="text-xl font-semibold tracking-tight">Your profile</SheetTitle>
            <SheetDescription>This is how people see you on RelayX.</SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-4">
            <div className="flex items-center gap-4 rounded-2xl bg-muted/60 p-4">
              <UserAvatar user={preview} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-medium">{preview.displayName}</p>
                <p className="truncate text-sm text-muted-foreground">@{me.username}</p>
              </div>
            </div>

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <FormField
              label="Display name"
              value={values.displayName}
              onChange={(e) => setValues((v) => ({ ...v, displayName: e.target.value }))}
              error={fieldErrors.displayName && "Use 1–50 characters."}
            />

            <div className="grid gap-2">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="profile-bio">Bio</Label>
                <span className="text-xs text-subtle-foreground tabular-nums">
                  {values.bio.length}/{BIO_MAX}
                </span>
              </div>
              <Textarea
                id="profile-bio"
                rows={3}
                maxLength={BIO_MAX}
                value={values.bio}
                onChange={(e) => setValues((v) => ({ ...v, bio: e.target.value }))}
                placeholder="A line about you"
                className="resize-none bg-card"
              />
            </div>

            <FormField
              label="Avatar URL"
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={values.avatarUrl}
              onChange={(e) => setValues((v) => ({ ...v, avatarUrl: e.target.value }))}
              error={fieldErrors.avatarUrl && "Enter a full image URL, starting with https://"}
              hint="Optional. Link to a square image."
            />
          </div>

          <SheetFooter className="flex-row justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="" disabled={save.isPending}>
              {save.isPending && <Spinner />}
              Save changes
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
