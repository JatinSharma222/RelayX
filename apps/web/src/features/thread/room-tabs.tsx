import { MessageCircle, Pin } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type RoomTab = "chat" | "pins";

/** Image 1's underline tabs under the room header. */
export function RoomTabs({
  value,
  onChange,
  pinCount,
}: {
  value: RoomTab;
  onChange: (tab: RoomTab) => void;
  pinCount?: number;
}) {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as RoomTab)}>
      <TabsList variant="line" className="h-10 gap-4 p-0">
        <TabsTrigger value="chat" className="px-0.5 text-[13px] after:bottom-0!">
          <MessageCircle />
          Chat
        </TabsTrigger>
        <TabsTrigger value="pins" className="px-0.5 text-[13px] after:bottom-0!">
          <Pin />
          Pins
          {pinCount ? (
            <span className="rounded-full bg-foreground/[0.07] px-1.5 text-[11px] tabular-nums">{pinCount}</span>
          ) : null}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
