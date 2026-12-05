import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { RegisterInputSchema } from "@repo/shared";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ApiError } from "@/lib/api";
import { fieldErrorsFrom } from "@/lib/form";

import { AuthLayout } from "./auth-layout";
import { FormField } from "./form-field";
import { useSignup } from "./session";

const FRIENDLY_ERRORS: Record<string, string> = {
  username: "3–32 characters: lowercase letters, numbers and underscores.",
  email: "Enter a valid email address.",
  password: "Use at least 8 characters.",
  displayName: "Keep it under 64 characters.",
};

export function SignUpPage() {
  const navigate = useNavigate();
  const signup = useSignup();

  const [values, setValues] = useState({ displayName: "", username: "", email: "", password: "" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function update(field: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (fieldErrors[field]) setFieldErrors(({ [field]: _, ...rest }) => rest);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();

    const parsed = RegisterInputSchema.safeParse({
      username: values.username.trim(),
      email: values.email.trim(),
      password: values.password,
      displayName: values.displayName.trim() || undefined,
    });

    if (!parsed.success) {
      const errors = fieldErrorsFrom(parsed.error);
      setFieldErrors(
        Object.fromEntries(Object.keys(errors).map((field) => [field, FRIENDLY_ERRORS[field] ?? errors[field]!]))
      );
      return;
    }

    signup.mutate(parsed.data, {
      onSuccess: () => navigate("/", { replace: true }),
    });
  }

  const error = signup.error instanceof ApiError ? signup.error : null;
  const formError =
    error?.status === 409 ? "That username or email is already taken." : error?.message;

  return (
    <AuthLayout
      title="Create your account"
      subtitle="A quiet place for real-time conversations."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/signin" className="font-medium text-brand-text underline-offset-4 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={onSubmit} className="grid gap-5">
        {formError && (
          <Alert variant="destructive" aria-live="polite">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}

        <FormField
          label="Display name"
          name="displayName"
          autoComplete="name"
          autoFocus
          placeholder="Maya Okafor"
          hint="Optional — defaults to your username."
          value={values.displayName}
          onChange={(e) => update("displayName", e.target.value)}
          error={fieldErrors.displayName}
        />
        <FormField
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="maya"
          value={values.username}
          onChange={(e) => update("username", e.target.value.toLowerCase())}
          error={fieldErrors.username}
          hint="Lowercase letters, numbers and underscores."
        />
        <FormField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(e) => update("email", e.target.value)}
          error={fieldErrors.email}
        />
        <FormField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={(e) => update("password", e.target.value)}
          error={fieldErrors.password}
          hint="At least 8 characters."
        />

        <Button type="submit" size="lg" className="mt-1 h-11 bg-brand text-brand-foreground hover:opacity-90" disabled={signup.isPending}>
          {signup.isPending && <Spinner />}
          {signup.isPending ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthLayout>
  );
}
