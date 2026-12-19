import { trpc } from "@/lib/trpc";
import { UNAUTHED_ERR_MSG } from "@shared/const";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import { getLoginUrl } from "./const";
import "./index.css";
import { isExpectedPublicRecoveryPath } from "@shared/publicRecoveryTelemetry";

// ─── Hardened QueryClient ─────────────────────────────────────────────────────
// Retry up to 3 times on transient failures, but never on auth/forbidden errors
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof TRPCClientError) {
          const code = error.data?.code;
          if (
            code === "UNAUTHORIZED" ||
            code === "FORBIDDEN" ||
            code === "NOT_FOUND" ||
            code === "BAD_REQUEST" ||
            code === "PRECONDITION_FAILED"
          ) {
            return false;
          }
        }
        return failureCount < 3;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10000),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: (failureCount, error) => {
        if (error instanceof TRPCClientError) {
          const code = error.data?.code;
          if (
            code === "UNAUTHORIZED" ||
            code === "FORBIDDEN" ||
            code === "BAD_REQUEST" ||
            code === "PRECONDITION_FAILED"
          ) {
            return false;
          }
        }
        return failureCount < 2;
      },
    },
  },
});

// ─── Auth redirect on 401 ─────────────────────────────────────────────────────
const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError)) return;
  if (typeof window === "undefined") return;
  if (error.message === UNAUTHED_ERR_MSG) {
    // Guard: a 401 on the login page means a public page is querying an
    // authenticated endpoint — redirecting there would reload it forever.
    if (window.location.pathname === getLoginUrl()) return;
    window.location.href = getLoginUrl();
  }
};

const isExpectedPublicRecoveryError = (error: unknown) =>
  error instanceof TRPCClientError &&
  error.data?.code === "NOT_FOUND" &&
  typeof window !== "undefined" &&
  isExpectedPublicRecoveryPath(window.location.pathname);

queryClient.getQueryCache().subscribe((event) => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    if (isExpectedPublicRecoveryError(error)) {
      console.info("[Public Link Recovery]", "An invalid or expired public link rendered its recovery state.");
    } else {
      console.error("[API Query Error]", error);
    }
  }
});

queryClient.getMutationCache().subscribe((event) => {
  if (event.type === "updated" && event.action.type === "error") {
    redirectToLoginIfUnauthorized(event.mutation.state.error);
    console.error("[API Mutation Error]", event.mutation.state.error);
  }
});

// ─── tRPC client ──────────────────────────────────────────────────────────────
const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);
