import { useEffect, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";

const DISMISS_KEY = "trueaxis-first-run-demo-dismissed";

/**
 * First-run prompt: when an account has no clients and no sample data yet, offer
 * to seed realistic sample clients, jobs, bookings, and invoices so the owner
 * can explore every dashboard in minutes. One click in, one click out — sample
 * rows are prefixed and never touch real data.
 */
export function FirstRunDemoPrompt() {
  const demoStatus = trpc.onboarding.demoStatus.useQuery(undefined, { refetchOnMount: "always" });
  const clients = trpc.clients.list.useQuery({ search: "", status: "all" });
  const trpcUtils = trpc.useUtils();
  const [dismissed, setDismissed] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try { setDismissed(sessionStorage.getItem(DISMISS_KEY) === "1"); } catch { setDismissed(false); }
  }, []);

  const seedDemo = trpc.onboarding.seedDemoData.useMutation({
    onMutate: () => setError(null),
    onSuccess: async () => {
      await trpcUtils.invalidate();
      dismiss();
    },
    onError: (err) => setError(err.message),
  });

  const dismiss = () => {
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* ignore */ }
    setDismissed(true);
  };

  const isLoading = demoStatus.isLoading || clients.isLoading;
  const hasClients = (clients.data?.length ?? 0) > 0;
  const seeded = demoStatus.data?.seeded === true;

  if (isLoading || dismissed || hasClients || seeded) return null;

  return (
    <section
      aria-labelledby="first-run-demo-heading"
      className="mx-auto mb-6 max-w-4xl rounded-lg border border-[#D4922A]/25 bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-3">
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-amber-ink" />
          <div>
            <h2 id="first-run-demo-heading" className="text-sm font-bold text-[var(--foreground)]">
              See TrueAxis HQ in action with sample data
            </h2>
            <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">
              Your account is empty. Load four sample clients with jobs, bookings, and invoices to explore every dashboard with realistic data.
              Sample records are clearly marked “Sample — ” and removable with one click; your real records are never touched.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          className="tap-target rounded-lg p-2 text-[var(--muted-foreground)] hover:bg-[var(--muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4922A]"
          aria-label="Skip sample data"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {error && (
        <p className="mt-3 text-xs font-medium text-red-600" role="alert">{error}</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => seedDemo.mutate()}
          disabled={seedDemo.isPending}
          className="bg-[#D4922A] text-[#221205] hover:bg-[#7A5210] hover:text-white"
        >
          {seedDemo.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          {seedDemo.isPending ? "Loading sample data…" : "Load sample data"}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={dismiss} disabled={seedDemo.isPending}>
          Start with an empty account
        </Button>
      </div>
    </section>
  );
}