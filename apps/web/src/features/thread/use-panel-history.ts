import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";

import { PHONE, useMediaQuery } from "@/lib/use-media-query";
import { useSidePanel, useSidePanelStore } from "@/state/side-panel";

/**
 * On phones the side panel is a screen of its own, so opening it adds a
 * history entry and Back (or the edge swipe) closes it instead of leaving the
 * room. The panel also closes when you leave, so a room always opens on its
 * messages. Wider screens keep each room's panel as it was.
 */
export function usePanelHistory(roomKey: string): void {
  const phone = useMediaQuery(PHONE);
  const open = useSidePanel(roomKey) !== undefined;
  const close = useSidePanelStore((state) => state.close);
  const location = useLocation();
  const navigate = useNavigate();
  const onEntry = (location.state as { panel?: boolean } | null)?.panel === true;
  const previous = useRef({ open: false, onEntry: false });

  useEffect(() => {
    const before = previous.current;
    previous.current = { open, onEntry };
    if (!phone) return;

    if (open && !onEntry) {
      if (before.onEntry) close(roomKey); // went Back
      else if (!before.open) navigate(location, { state: { panel: true } }); // just opened
    } else if (!open && onEntry) {
      if (before.open) navigate(-1); // closed with its button
      else navigate(location, { replace: true, state: null }); // stale entry (reload, Forward)
    }
  }, [phone, open, onEntry, roomKey, close, navigate, location]);

  // Checked a moment later: React's StrictMode unmounts and remounts once in
  // development, which mustn't close a panel opened just before the room.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setTimeout(() => {
        if (!mounted.current && window.matchMedia(PHONE).matches) close(roomKey);
      });
    };
  }, [roomKey, close]);
}
