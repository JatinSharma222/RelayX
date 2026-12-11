import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { clearSessions } from "@/lib/local-session";
import { resetDrafts } from "@/state/drafts";
import { useIslandStore } from "@/state/island";
import { api, ApiError, onSessionExpired, type Me } from "@/lib/api";

export const meQueryKey = ["me"] as const;

/** The signed-in user, `null` when signed out, `undefined` while loading. */
export function useMe() {
  return useQuery<Me | null, ApiError>({
    queryKey: meQueryKey,
    queryFn: async () => {
      try {
        return await api.me();
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
          return null;
        }
        throw error;
      }
    },
    staleTime: Infinity,
    retry: (failureCount, error) => error.status !== 401 && failureCount < 2,
  });
}

/**
 * The signed-in user. Only use below <RequireAuth>, where it is guaranteed.
 * While signing out, components may render once more before they're unmounted;
 * they keep the user they had.
 */
export function useCurrentUser(): Me {
  const { data } = useMe();
  const last = useRef(data);
  if (data) last.current = data;
  if (!last.current) throw new Error("useCurrentUser used outside an authenticated route");
  return last.current;
}

export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: api.login,
    onSuccess: (user) => {
      queryClient.setQueryData(meQueryKey, user);
    },
  });
}

export function useSignup() {
  const queryClient = useQueryClient();

  return useMutation({
    // Signup doesn't set the auth cookie, so log in straight after.
    mutationFn: async (input: {
      username: string;
      email: string;
      password: string;
      displayName?: string;
    }) => {
      await api.signup(input);
      return api.login({ emailOrUsername: input.username, password: input.password });
    },
    onSuccess: (user) => {
      queryClient.setQueryData(meQueryKey, user);
    },
  });
}

const logoutKey = ["logout"] as const;

/** Whether you're signing out yourself right now (so losing the session is no surprise). */
export function isSigningOut(queryClient: QueryClient): boolean {
  return queryClient.isMutating({ mutationKey: logoutKey }) > 0;
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationKey: logoutKey,
    mutationFn: api.logout,
    // Only the server can end the session and remove its cookie: if it can't be
    // reached you're still signed in, and looking signed out would be a lie.
    onError: () => {
      useIslandStore.getState().showFlash({ kind: "notice", text: "Couldn't sign you out. Try again" });
    },
    onSuccess: () => {
      resetDrafts();
      clearSessions();
      queryClient.clear();
      queryClient.setQueryData(meQueryKey, null);
      navigate("/signin", { replace: true });
    },
  });
}

/**
 * When an authenticated request comes back 401, drop the cached user so
 * route guards send the user to sign in (with a note explaining why).
 */
export function useSessionExpiryHandler() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(
    () =>
      onSessionExpired(() => {
        if (!queryClient.getQueryData(meQueryKey) || isSigningOut(queryClient)) return;
        queryClient.clear();
        queryClient.setQueryData(meQueryKey, null);
        navigate("/signin?expired=1", { replace: true });
      }),
    [queryClient, navigate]
  );
}
