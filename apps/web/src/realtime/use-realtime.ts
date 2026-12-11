import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { isSigningOut, meQueryKey } from "@/features/auth/session";
import { api, ApiError } from "@/lib/api";

import { relay } from "./relay-client";
import { startRealtime } from "./sync";

/** Runs the realtime layer for the signed-in user while mounted. */
export function useRealtime(currentUser: { id: string; username: string }): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(
    () =>
      startRealtime(
        queryClient,
        currentUser,
        (room) => navigate(room.type === "CONVERSATION" ? `/c/${room.id}` : `/s/${serverOfChannel(room.id)}/${room.id}`),
        (serverId) => {
          const { pathname } = window.location;
          if (pathname === `/s/${serverId}` || pathname.startsWith(`/s/${serverId}/`)) navigate("/", { replace: true });
        }
      ),
    // navigate is stable enough; restarting the socket on every render would be wrong.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, currentUser.id, currentUser.username]
  );

  /** Finds the server that owns a channel from the cached server details. */
  function serverOfChannel(channelId: string): string {
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ["server"] })) {
      const server = query.state.data as { id: string; channels: { id: string }[] } | undefined;
      if (server?.channels.some((c) => c.id === channelId)) return server.id;
    }
    return "";
  }

  // Couldn't connect, or the gateway hung up on our session. Only
  // the API can tell; if it's the session, send the user to sign in.
  useEffect(
    () =>
      relay.onRefused(() => {
        api.me().catch((error: unknown) => {
          if (isSigningOut(queryClient) || !queryClient.getQueryData(meQueryKey)) return; // already on it
          if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
            relay.endSession();
            queryClient.clear();
            queryClient.setQueryData(meQueryKey, null);
            navigate("/signin?expired=1", { replace: true });
          }
        });
      }),
    [queryClient, navigate]
  );
}
