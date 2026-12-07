import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { LoginInputSchema } from "@repo/shared";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ApiError } from "@/lib/api";
import { fieldErrorsFrom } from "@/lib/form";

import { AuthLayout } from "./auth-layout";
import { FormField } from "./form-field";
import { useLogin } from "./session";

/**
 * The account created by `bun run db:seed:demo`. Pre-filled in dev builds so
 * anyone trying the project can sign in with one click; production builds
 * only do this when built with VITE_DEMO_LOGIN=true.
 */
const DEMO_LOGIN =
  import.meta.env.DEV || import.meta.env.VITE_DEMO_LOGIN === "true"
    ? { emailOrUsername: "maya_chen", password: "demo-password" }
    : null;

export function SignInPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const login = useLogin();

  const [values, setValues] = useState(DEMO_LOGIN ?? { emailOrUsername: "", password: "" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const sessionExpired = searchParams.get("expired") === "1";
  const next = searchParams.get("next");

  function update(field: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (fieldErrors[field]) setFieldErrors(({ [field]: _, ...rest }) => rest);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();

    const parsed = LoginInputSchema.safeParse({
      emailOrUsername: values.emailOrUsername.trim(),
      password: values.password,
    });

    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }

    login.mutate(parsed.data, {
      onSuccess: () => navigate(next?.startsWith("/") ? next : "/", { replace: true }),
    });
  }

  const error = login.error instanceof ApiError ? login.error : null;
  const formError =
    error?.status === 401
      ? DEMO_LOGIN && values.emailOrUsername.trim() === DEMO_LOGIN.emailOrUsername
        ? import.meta.env.DEV
          ? "The demo account doesn't exist yet. Run `bun run db:seed:demo` and try again."
          : "The demo password is demo-password. If that doesn't work, try again in a minute."
        : "That username or password doesn't match."
      : error?.message;

  return (
    <AuthLayout
      title="Sign in to RelayX"
      subtitle="Use your username or email address."
      footer={
        <>
          Don't have an account?{" "}
          <Link to="/signup" className="text-link hover:underline">
            Create one now
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={onSubmit} className="grid gap-5">
        {sessionExpired && !login.isError && (
          <Alert>
            <AlertDescription>Your session ended. Sign in again to continue.</AlertDescription>
          </Alert>
        )}
        {DEMO_LOGIN && !formError && (
          <Alert>
            <AlertDescription>
              The demo account is filled in. Press Sign in to look around.
            </AlertDescription>
          </Alert>
        )}
        {formError && (
          <Alert variant="destructive" aria-live="polite">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}

        <FormField
          label="Username or email"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          value={values.emailOrUsername}
          onChange={(e) => update("emailOrUsername", e.target.value)}
          error={fieldErrors.emailOrUsername && "Enter your username or email."}
        />
        <FormField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={values.password}
          onChange={(e) => update("password", e.target.value)}
          error={fieldErrors.password && "Enter your password."}
        />

        <Button type="submit" size="lg" className="mt-2 h-11 w-full text-[0.9375rem]" disabled={login.isPending}>
          {login.isPending && <Spinner />}
          {login.isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
