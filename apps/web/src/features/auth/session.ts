import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { clearSessions } from "@/lib/local-session";
import { resetDrafts } from "@/state/drafts";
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

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: api.logout,
    onSettled: () => {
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
        if (!queryClient.getQueryData(meQueryKey)) return;
        queryClient.clear();
        queryClient.setQueryData(meQueryKey, null);
        navigate("/signin?expired=1", { replace: true });
      }),
    [queryClient, navigate]
  );
}
