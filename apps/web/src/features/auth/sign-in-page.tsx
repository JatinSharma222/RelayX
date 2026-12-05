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

export function SignInPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const login = useLogin();

  const [values, setValues] = useState({ emailOrUsername: "", password: "" });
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
    error?.status === 401 ? "That username or password doesn't match." : error?.message;

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to pick up where you left off."
      footer={
        <>
          New to RelayX?{" "}
          <Link to="/signup" className="font-medium text-brand-text underline-offset-4 hover:underline">
            Create an account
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

        <Button type="submit" size="lg" className="mt-1 h-11 bg-brand text-brand-foreground hover:opacity-90" disabled={login.isPending}>
          {login.isPending && <Spinner />}
          {login.isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
