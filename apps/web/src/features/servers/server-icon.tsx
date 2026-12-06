import { initials, monogramTint } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

/** Rounded-square monogram for a server (rounded squares = groups, circles = people). */
export function ServerIcon({
  server,
  className,
}: {
  server: { id: string; name: string; iconUrl?: string | null };
  className?: string;
}) {
  if (server.iconUrl) {
    return (
      <img src={server.iconUrl} alt="" className={cn("size-6 shrink-0 rounded-md object-cover", className)} />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md text-[length:max(0.625rem,10px)] font-semibold",
        monogramTint(server.id),
        className
      )}
    >
      {initials(server.name)}
    </span>
  );
}
