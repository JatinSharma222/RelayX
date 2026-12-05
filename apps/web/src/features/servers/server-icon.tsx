import { initials, toneFor } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

export function ServerIcon({
  server,
  className,
}: {
  server: { id: string; name: string; iconUrl?: string | null };
  className?: string;
}) {
  if (server.iconUrl) {
    return <img src={server.iconUrl} alt="" className={cn("size-full object-cover", className)} />;
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-full place-items-center bg-linear-to-br text-sm font-semibold tracking-wide text-white",
        toneFor(server.id),
        className
      )}
    >
      {initials(server.name)}
    </span>
  );
}
