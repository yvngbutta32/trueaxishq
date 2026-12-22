import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { AlertCircle, Bell, Calendar, Check, CheckCircle, FileText, Inbox, MessageSquare, RefreshCw } from "lucide-react";
import type { ActivePanel } from "./shared";

// ─── Smart Inbox Panel ───────────────────────────────────────────────────────
type InboxItem = { id: string; type: string; title: string; body: string; link?: string; createdAt: Date; read: boolean; meta?: Record<string, any> };

const FILTERS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "messages", label: "Messages" },
  { id: "bookings", label: "Bookings" },
  { id: "invoices", label: "Invoices" },
] as const;

function SmartInboxPanel({ setActivePanel }: { setActivePanel: (p: ActivePanel) => void }) {
  const utils = trpc.useUtils();
  const { data: feed = [], isLoading, isError, refetch, isFetching } = trpc.inbox.list.useQuery({ limit: 50 }, { retry: 1 });
  const markRead = trpc.inbox.markRead.useMutation({
    onSuccess: () => utils.inbox.list.invalidate(),
    onError: () => toast.error("Could not mark that item as read. Try again."),
  });
  const markAll = trpc.inbox.markAllRead.useMutation({
    onSuccess: () => utils.inbox.list.invalidate(),
    onError: () => toast.error("Could not mark all items as read. Try again."),
  });

  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");

  const items = feed as InboxItem[];
  const filtered = items.filter(item => {
    if (filter === "unread") return !item.read;
    if (filter === "messages") return item.type === "message";
    if (filter === "bookings") return item.type === "booking";
    if (filter === "invoices") return ["invoice", "invoice_paid", "invoice_overdue"].includes(item.type);
    return true;
  });

  const unreadCount = items.filter(f => !f.read).length;

  const typeIcon = (type: string) => {
    if (type === "message") return <MessageSquare className="w-4 h-4 text-[var(--brand-navy-ink)]" aria-hidden="true" />;
    if (type === "booking") return <Calendar className="w-4 h-4 text-amber-ink" aria-hidden="true" />;
    if (type === "invoice_paid") return <CheckCircle className="w-4 h-4 text-emerald-700" aria-hidden="true" />;
    if (type === "invoice_overdue") return <AlertCircle className="w-4 h-4 text-red-600" aria-hidden="true" />;
    if (type === "invoice") return <FileText className="w-4 h-4 text-[var(--foreground-soft)]" aria-hidden="true" />;
    if (type === "success") return <CheckCircle className="w-4 h-4 text-emerald-700" aria-hidden="true" />;
    if (type === "warning") return <AlertCircle className="w-4 h-4 text-orange-600" aria-hidden="true" />;
    return <Bell className="w-4 h-4 text-[var(--foreground-soft)]" aria-hidden="true" />;
  };

  const typeColor = (type: string) => {
    if (type === "message") return "bg-[#1B2D4F]/[0.06] border-[#1B2D4F]/20";
    if (type === "booking") return "bg-amber-500/10 border-amber-500/20";
    if (type === "invoice_paid") return "bg-green-500/10 border-green-100";
    if (type === "invoice_overdue") return "bg-red-500/10 border-red-100";
    if (type === "warning") return "bg-orange-50 border-orange-100";
    if (type === "success") return "bg-green-500/10 border-green-100";
    return "bg-[var(--background)] border-[var(--border)]";
  };

  const openItem = (item: InboxItem) => {
    if (!item.read && item.meta?.notifId) markRead.mutate({ notifId: item.meta.notifId });
    if (item.link) setActivePanel(item.link.includes("panel=") ? (item.link.split("panel=")[1].split("&")[0] as ActivePanel) : "overview");
  };

  return (
    <div className="max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="text-xl font-bold text-[var(--foreground)]">Smart Inbox</h2>
          <p className="text-sm text-[var(--foreground-soft)] mt-0.5" role="status" aria-live="polite">
            {isLoading ? "Loading activity…" : unreadCount > 0 ? `${unreadCount} unread item${unreadCount !== 1 ? "s" : ""}` : "All caught up"}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm" type="button" onClick={() => markAll.mutate()} disabled={markAll.isPending}
            className="text-xs gap-1.5 min-h-10">
            <Check className="w-3.5 h-3.5" aria-hidden="true" /> {markAll.isPending ? "Marking…" : "Mark all read"}
          </Button>
        )}
      </div>

      {/* Filter chips */}
      <div className="flex gap-2 mb-5 flex-wrap" role="group" aria-label="Filter inbox items">
        {FILTERS.map(f => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
            className={`min-h-10 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4922A] ${
              filter === f.id ? "bg-[#D4922A] text-[#221205]" : "bg-white border border-[var(--border)] text-[var(--muted-foreground)] hover:border-[#D4922A]"
            }`}>
            {f.label}{f.id === "unread" && unreadCount > 0 ? ` (${unreadCount})` : ""}
          </button>
        ))}
      </div>

      {/* Feed */}
      {isLoading ? (
        <div className="space-y-3" aria-hidden="true">{[...Array(5)].map((_, i) => <div key={i} className="h-20 bg-white rounded-xl animate-pulse" />)}</div>
      ) : isError ? (
        <div className="text-center py-16 rounded-xl border border-red-200 bg-red-50/60 px-4" role="alert">
          <AlertCircle className="w-8 h-8 text-red-600 mx-auto mb-3" aria-hidden="true" />
          <p className="font-semibold text-red-800">Could not load your inbox</p>
          <p className="text-sm text-red-700/80 mt-1">Check your connection and try again.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching} className="mt-4 gap-1.5">
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> {isFetching ? "Retrying…" : "Try again"}
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20">
          <div className="w-16 h-16 rounded-xl bg-[var(--muted)] flex items-center justify-center mx-auto mb-4">
            <Inbox className="w-8 h-8 text-[var(--muted-foreground)]" aria-hidden="true" />
          </div>
          <p className="font-semibold text-[var(--foreground)]">{items.length === 0 ? "Nothing here yet" : "No items match this filter"}</p>
          <p className="text-sm text-[var(--foreground-soft)] mt-1">
            {items.length === 0 ? "New bookings, messages, and payments will appear here." : "Try another filter or show everything."}
          </p>
          {items.length > 0 && filter !== "all" && (
            <Button type="button" variant="outline" size="sm" onClick={() => setFilter("all")} className="mt-4">Show all items</Button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => openItem(item)}
              className={`flex w-full items-start gap-3 p-4 text-left rounded-xl border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4922A] ${
                item.read ? "bg-white border-[var(--border)]" : typeColor(item.type)
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-[color-mix(in_oklab,var(--card)_90%,transparent)] border border-[var(--border)] flex items-center justify-center flex-shrink-0 mt-0.5">
                {typeIcon(item.type)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <p className={`text-sm font-semibold truncate ${item.read ? "text-[var(--foreground)]" : "text-[var(--foreground)]"}`}>
                    {!item.read && <span className="sr-only">Unread: </span>}{item.title}
                  </p>
                  {!item.read && <span className="w-2 h-2 rounded-full bg-[#D4922A] flex-shrink-0 mt-1" aria-hidden="true" />}
                </div>
                <p className="text-xs text-[var(--foreground-soft)] mt-0.5 line-clamp-2">{item.body}</p>
                <p className="text-[10px] text-[var(--foreground-soft)] mt-1">{new Date(item.createdAt).toLocaleString()}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export { SmartInboxPanel };
