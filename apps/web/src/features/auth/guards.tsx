import { Navigate, Outlet, useLocation } from "react-router";

import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";

import { useMe, useSessionExpiryHandler } from "./session";

function Splash() {
  return (
    <div className="grain grid h-full place-items-center bg-chrome" aria-busy="true" aria-label="Loading RelayX">
      <BrandMark className="size-10 animate-pulse motion-reduce:animate-none" />
    </div>
  );
}

function Unreachable({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <div className="grain grid h-full place-items-center bg-chrome p-6">
      <div className="max-w-sm text-center">
        <BrandMark className="mx-auto size-9" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">Can't reach RelayX</h1>
        <p className="mt-2 text-muted-foreground">
          We couldn't check your session. Make sure you're online, then try again.
        </p>
        <Button className="mt-6" variant="secondary" onClick={onRetry} disabled={retrying}>
          {retrying ? "Retrying…" : "Try again"}
        </Button>
      </div>
    </div>
  );
}

/** Renders child routes only for a signed-in user. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();
  useSessionExpiryHandler();

  if (me.isPending) return <Splash />;

  if (me.isError) {
    return <Unreachable onRetry={() => void me.refetch()} retrying={me.isFetching} />;
  }

  if (!me.data) {
    const next = location.pathname + location.search;
    const target = next === "/" ? "/signin" : `/signin?next=${encodeURIComponent(next)}`;
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}

/** Keeps signed-in users away from the sign-in / sign-up screens. */
export function RedirectIfAuthenticated() {
  const me = useMe();

  if (me.isPending) return <Splash />;
  if (me.data) return <Navigate to="/" replace />;

  return <Outlet />;
}
