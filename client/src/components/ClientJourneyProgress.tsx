import { Check } from "lucide-react";

export type JourneyStep = { id: string; label: string };

/**
 * Shared progress indicator for token-based client journeys (booking, proposals).
 * Labels stay visible at 375px so a client always knows where they are.
 */
export function ClientJourneyProgress({ steps, currentId, ariaLabel }: { steps: JourneyStep[]; currentId: string; ariaLabel: string }) {
  const currentIndex = Math.max(0, steps.findIndex(step => step.id === currentId));
  return (
    <nav aria-label={ariaLabel} className="border-b border-[var(--border)] bg-[var(--background)]">
      <ol className="mx-auto flex max-w-xl items-center gap-1.5 px-4 py-3 sm:gap-2">
        {steps.map((step, index) => {
          const isDone = index < currentIndex;
          const isCurrent = index === currentIndex;
          return (
            <li key={step.id} className="flex min-w-0 flex-1 items-center gap-1.5" aria-current={isCurrent ? "step" : undefined}>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  isDone
                    ? "bg-[#B77A1B] text-white"
                    : isCurrent
                      ? "border-2 border-[#B77A1B] bg-[#D4922A]/20 text-[var(--brand-amber-ink)]"
                      : "bg-[var(--muted)] text-gray-700"
                }`}
                aria-hidden="true"
              >
                {isDone ? <Check className="h-3.5 w-3.5" /> : index + 1}
              </span>
              <span className={`truncate text-[11px] font-semibold sm:text-xs ${isCurrent ? "text-[var(--brand-amber-ink)]" : isDone ? "text-[var(--foreground)]" : "text-gray-700"}`}>
                {step.label}
              </span>
              {index < steps.length - 1 && <span className="mx-1 h-px min-w-2 flex-1 bg-[var(--border)]" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
