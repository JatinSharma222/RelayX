import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";

import { TooltipProvider } from "@/components/ui/tooltip";
import { RedirectIfAuthenticated, RequireAuth } from "@/features/auth/guards";
import { SignInPage } from "@/features/auth/sign-in-page";
import { SignUpPage } from "@/features/auth/sign-up-page";
import { AppShell } from "@/features/shell/app-shell";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const router = createBrowserRouter([
  {
    element: <RedirectIfAuthenticated />,
    children: [
      { path: "/signin", element: <SignInPage /> },
      { path: "/signup", element: <SignUpPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        // One persistent shell: switching conversations must not remount it
        // (that would tear down the realtime connection).
        path: "/",
        element: <AppShell />,
        children: [
          { index: true },
          { path: "c/:conversationId" },
          { path: "s/:serverId" },
          { path: "s/:serverId/:channelId" },
          { path: "mentions" },
          { path: "threads" },
          { path: "search" },
          // Home as its own screen: on phones "/" is the room list.
          { path: "catch-up" },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
