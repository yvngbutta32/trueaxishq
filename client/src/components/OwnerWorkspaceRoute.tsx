import type { ReactNode } from "react";
import { Redirect } from "wouter";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";

export function OwnerWorkspaceRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { data: staffWorkspaces = [], isLoading: workspacesLoading, isError: workspacesError, refetch } = trpc.staffAccess.workspaces.useQuery(undefined, {
    enabled: Boolean(user),
    retry: false,
  });

  if (loading || (Boolean(user) && workspacesLoading)) {
    return <div className="grid min-h-screen place-items-center bg-[var(--background)]" role="status" aria-label="Checking workspace access"><Loader2 className="h-7 w-7 animate-spin text-amber-ink" /></div>;
  }

  if (user && workspacesError) {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--background)] px-6 text-center">
        <div role="alert" className="max-w-md space-y-4">
          <h1 className="text-lg font-semibold text-[var(--foreground)]">Workspace access could not be checked</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Your data is safe. Retry the access check, or sign out and try again.</p>
          <button type="button" onClick={() => void refetch()} className="rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Retry</button>
        </div>
      </main>
    );
  }

  if (user && staffWorkspaces.length > 0) {
    return <Redirect to="/staff" />;
  }

  return <>{children}</>;
}
