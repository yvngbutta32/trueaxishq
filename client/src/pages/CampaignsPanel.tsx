import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Mail, Send, Trash2, Users } from "lucide-react";

type Audience = "all_clients" | "unpaid_invoices" | "completed_jobs" | "inactive_90d";

const AUDIENCE_LABELS: Record<Audience, string> = {
  all_clients: "All clients",
  unpaid_invoices: "Clients with unpaid invoices",
  completed_jobs: "Clients with completed jobs",
  inactive_90d: "Clients inactive 90+ days",
};

export default function CampaignsPanel() {
  const utils = trpc.useUtils();
  const { data: campaigns = [], isLoading } = trpc.campaigns.list.useQuery();
  const [name, setName] = useState("");
  const [channel, setChannel] = useState<"email" | "sms">("email");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>("all_clients");
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [scheduleAt, setScheduleAt] = useState("");

  const preview = trpc.campaigns.previewAudience.useQuery({ audience }, { enabled: false });

  const create = trpc.campaigns.create.useMutation({
    onSuccess: () => {
      utils.campaigns.list.invalidate();
      setName(""); setSubject(""); setBody("");
      toast.success("Campaign created.");
    },
    onError: (e) => toast.error(e.message),
  });

  const send = trpc.campaigns.send.useMutation({
    onSuccess: (r) => {
      utils.campaigns.list.invalidate();
      toast.success(`Sent to ${r.delivered} of ${r.sent} recipients.`);
    },
    onError: (e) => toast.error(e.message),
  });

  const schedule = trpc.campaigns.schedule.useMutation({
    onSuccess: () => {
      utils.campaigns.list.invalidate();
      setScheduleAt("");
      toast.success("Campaign scheduled.");
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = trpc.campaigns.delete.useMutation({
    onSuccess: () => {
      utils.campaigns.list.invalidate();
      toast.success("Campaign deleted.");
    },
    onError: (e) => toast.error(e.message),
  });

  const handlePreview = async () => {
    const r = await preview.refetch();
    if (r.data) setPreviewCount(r.data.count);
  };

  const handleCreate = () => {
    if (!name.trim() || !body.trim()) {
      toast.error("Name and message are required.");
      return;
    }
    create.mutate({ name, channel, subject: subject || undefined, body, audience });
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[color-mix(in oklab,var(--foreground) 10%,transparent)] bg-white p-5">
        <h3 className="font-bold text-[var(--foreground)]">New campaign</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Input placeholder="Campaign name" value={name} onChange={(e) => setName(e.target.value)} />
          <Select value={channel} onValueChange={(v) => setChannel(v as "email" | "sms")}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="sms">SMS</SelectItem>
            </SelectContent>
          </Select>
          {channel === "email" && (
            <Input placeholder="Subject line" value={subject} onChange={(e) => setSubject(e.target.value)} className="sm:col-span-2" />
          )}
          <Select value={audience} onValueChange={(v) => setAudience(v as Audience)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(AUDIENCE_LABELS) as Audience[]).map((a) => (
                <SelectItem key={a} value={a}>{AUDIENCE_LABELS[a]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" onClick={handlePreview} disabled={preview.isFetching}>
            {preview.isFetching ? "Counting…" : "Preview audience"}
          </Button>
        </div>
        {previewCount !== null && (
          <p className="mt-2 text-xs text-[color-mix(in oklab,var(--foreground) 62%,transparent)]">
            {previewCount} recipient{previewCount === 1 ? "" : "s"} will receive this campaign.
          </p>
        )}
        <Textarea
          className="mt-3"
          rows={4}
          placeholder="Message. Use {name} and {business} placeholders."
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="mt-3 flex justify-end">
          <Button onClick={handleCreate} disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Save draft"}
          </Button>
        </div>
      </section>

      <section>
        <h3 className="font-bold text-[var(--foreground)]">Campaigns</h3>
        {isLoading ? (
          <p className="mt-3 text-sm text-[color-mix(in oklab,var(--foreground) 62%,transparent)]">Loading…</p>
        ) : campaigns.length === 0 ? (
          <p className="mt-3 text-sm text-[color-mix(in oklab,var(--foreground) 62%,transparent)]">No campaigns yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {campaigns.map((c) => (
              <li key={c.id} className="rounded-lg border border-[color-mix(in oklab,var(--foreground) 10%,transparent)] bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[var(--foreground)]">{c.name}</p>
                    <p className="text-xs text-[color-mix(in oklab,var(--foreground) 62%,transparent)]">
                      {c.channel.toUpperCase()} · {AUDIENCE_LABELS[c.audience as Audience]} · {c.status}
                      {c.recipientCount ? ` · ${c.deliveredCount}/${c.recipientCount} delivered` : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    {c.status === "draft" && (
                      <div className="flex items-center gap-2">
                        <input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="rounded-md border border-input bg-[var(--background)] px-2 py-1 text-xs" />
                        <Button size="sm" variant="outline" onClick={() => schedule.mutate({ id: c.id, scheduledAt: new Date(scheduleAt).toISOString() })} disabled={schedule.isPending || !scheduleAt}>
                          Schedule
                        </Button>
                        <Button size="sm" onClick={() => send.mutate({ id: c.id })} disabled={send.isPending}>
                          <Send className="mr-1 h-4 w-4" /> Send
                        </Button>
                      </div>
                    )}
                    {c.status !== "sending" && (
                      <Button size="sm" variant="outline" onClick={() => remove.mutate({ id: c.id })} disabled={remove.isPending}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
