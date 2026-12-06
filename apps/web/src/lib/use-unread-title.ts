import { useEffect } from "react";

import { useIslandStore } from "@/state/island";

const BASE_TITLE = "RelayX";

/** Puts the total unread count in the tab title, e.g. "(3) RelayX". */
export function useUnreadTitle(): void {
  const total = useIslandStore((state) => {
    let sum = 0;
    for (const count of Object.values(state.unread)) sum += count;
    return sum;
  });

  useEffect(() => {
    document.title = total > 0 ? `(${total > 99 ? "99+" : total}) ${BASE_TITLE}` : BASE_TITLE;
    return () => {
      document.title = BASE_TITLE;
    };
  }, [total]);
}
