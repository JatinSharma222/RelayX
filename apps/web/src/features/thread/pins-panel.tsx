import { Pin } from "lucide-react";

import type { Room } from "@/lib/queries";

/** Pinned messages of a room (filled in once pinning exists). */
export function PinsPanel(_: { room: Room }) {
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div className="max-w-xs">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-foreground/[0.05] text-muted-foreground">
          <Pin className="size-5" />
        </span>
        <p className="mt-4 font-semibold">No pinned messages</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Pin important messages from their menu to keep them here.
        </p>
      </div>
    </div>
  );
}
