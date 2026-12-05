import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { meQueryKey } from "@/features/auth/session";
import { api, ApiError } from "@/lib/api";

import { relay } from "./relay-client";
import { startRealtime } from "./sync";

/** Runs the realtime layer for the signed-in user while mounted. */
export function useRealtime(currentUserId: string): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => startRealtime(queryClient, currentUserId), [queryClient, currentUserId]);

  // The gateway rejected our session: confirm with the API, then send the user to sign in.
  useEffect(
    () =>
      relay.subscribe((state) => {
        if (state.status !== "unauthorized") return;

        api.me().catch((error: unknown) => {
          if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
            queryClient.clear();
            queryClient.setQueryData(meQueryKey, null);
            navigate("/signin?expired=1", { replace: true });
          }
        });
      }),
    [queryClient, navigate]
  );
}
