import { Button } from "@/components/ui/button";
import { useCurrentUser, useLogout } from "@/features/auth/session";

// Placeholder shell — replaced by the conversation list + thread layout.
export function AppShell() {
  const me = useCurrentUser();
  const logout = useLogout();

  return (
    <div className="grid h-full place-items-center">
      <div className="text-center">
        <p className="font-serif text-4xl">Hello, {me.displayName}</p>
        <Button className="mt-6" variant="secondary" onClick={() => logout.mutate()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
