import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Shared empty state for dashboard panels: icon, short title, plain reason, optional next action. */
export function PanelEmpty({ icon: Icon, title, description, action }: { icon: LucideIcon; title: string; description: ReactNode; action?: ReactNode }) {
  return (
    <div className="p-8 text-center">
      <Icon className="mx-auto h-7 w-7 text-[color-mix(in oklab, var(--foreground) 25%, transparent)]" aria-hidden="true" />
      <p className="mt-2 text-sm font-semibold text-[var(--foreground)]">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[var(--muted-foreground)]">{description}</p>
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}
