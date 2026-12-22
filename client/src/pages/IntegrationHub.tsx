import { useMemo, useState, useEffect } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { trpc } from "@/lib/trpc";
import { useFeatureAllowed } from "@/components/FeatureLock";
import { TerminalSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { VOICE_LANGUAGE_OPTIONS, normalizeLanguageOption, type VoiceLanguageOptionCode } from "../../../shared/voiceLanguageOptions";
import { CustomerTwilioCard } from "./CustomerTwilioCard";
import { Bell, CalendarDays, CheckCircle2, CreditCard, ExternalLink, Loader2, MessageSquare, Phone, PlugZap, ShieldCheck, XCircle } from "lucide-react";

type Provider = "google_calendar" | "outlook_calendar" | "quickbooks" | "gmail" | "outlook" | "slack" | "twilio" | "zapier" | "stripe";
type Category = "calendar" | "accounting" | "communications" | "automation" | "payments";

const categoryMeta: Record<Category, { label: string; icon: typeof CalendarDays }> = {
  calendar: { label: "Calendar", icon: CalendarDays },
  accounting: { label: "Accounting", icon: CreditCard },
  communications: { label: "Communications", icon: MessageSquare },
  automation: { label: "Automation", icon: PlugZap },
  payments: { label: "Payments", icon: ShieldCheck },
};

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function StripeConnectCard() {
  const utils = trpc.useUtils();
  const { data: status } = trpc.stripeConnect.status.useQuery();
  const start = trpc.stripeConnect.start.useMutation({
    onError: e => toast.error(e.message),
  });
  const disconnect = trpc.stripeConnect.disconnect.useMutation({
    onSuccess: () => { void utils.stripeConnect.status.invalidate(); toast.info("Your Stripe account is disconnected. Client payments are paused until you reconnect."); },
    onError: e => toast.error(e.message),
  });

  const account = status?.account ?? null;
  const platformConfigured = status?.platformConfigured ?? false;

  return <section className="rounded-lg border border-[#D4922A]/25 bg-[#D4922A]/5 p-4">
    <div className="flex gap-3">
      <CreditCard className="mt-0.5 h-5 w-5 flex-shrink-0 text-[var(--brand-amber-ink)]" />
      <div className="flex-1">
        <h2 className="text-sm font-bold text-[var(--foreground)]">Client payments — your own Stripe account</h2>
        <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">Client money from invoices and booking deposits goes straight to <strong>your</strong> Stripe account, never through the platform. Connect once and payouts land in your bank.</p>
        <div className="mt-3 rounded-lg bg-white px-3 py-2">
          {!platformConfigured ? <p className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Stripe is not configured on this deployment yet. You can mark invoices paid manually at any time; card checkout unlocks once the platform key is set.</p>
            : !account ? <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">No Stripe account connected yet. Card checkout for clients stays off until you connect your own account.</p><Button size="sm" onClick={() => start.mutate(undefined, { onSuccess: r => { window.location.href = r.url; } })} disabled={start.isPending} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">{start.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Connect Stripe"}</Button></div>
            : <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--foreground)]">{account.id}</p>
                  <p className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{account.chargesEnabled ? "Charges enabled — clients can pay by card." : account.detailsSubmitted ? "Charges pending — Stripe is finishing your account review." : "Onboarding not finished yet — complete it to accept client card payments."}</p>
                </div>
                <div className="flex gap-2">
                  {!account.chargesEnabled && <Button size="sm" onClick={() => start.mutate(undefined, { onSuccess: r => { window.location.href = r.url; } })} disabled={start.isPending} variant="outline" className="border-[#D4922A]/40 text-[var(--brand-amber-ink)]">Continue onboarding</Button>}
                  <Button size="sm" variant="outline" onClick={() => disconnect.mutate()} disabled={disconnect.isPending} className="border-rose-200 text-rose-700 hover:bg-rose-50">Disconnect</Button>
                </div>
              </div>}
        </div>
      </div>
    </div>
  
  <section className="mt-2 rounded-lg border border-[#1B2D4F]/15 bg-[var(--muted)] p-4">
    <div className="flex gap-3">
      <TerminalSquare className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-pine-ink)]" />
      <div className="flex-1">
        <h2 className="text-sm font-bold text-[var(--foreground)]">Card-present &amp; Tap to Pay (Stripe Terminal)</h2>
        <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">Take payments in person with a Stripe Terminal-compatible reader. Connection tokens are issued on <strong>your</strong> connected Stripe account, and any card-present payment can be recorded on an invoice — even from a reader you already own, at $0 fixed cost.</p>
        <div className="mt-3 rounded-lg bg-white px-3 py-2">
          <TerminalStatus />
        </div>
      </div>
    </div>
  </section>
</section>;
}


function VoiceReceptionistCard() {
  const status = trpc.voice.status.useQuery();
  const calls = trpc.voice.calls.useQuery();
  const line = trpc.voice.myLine.useQuery();
  const requestLine = trpc.voice.requestLine.useMutation({ onSuccess: () => void line.refetch() });
  const releaseLine = trpc.voice.releaseLine.useMutation({ onSuccess: () => void line.refetch() });
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [areaCode, setAreaCode] = useState("");
  const save = trpc.voice.updateSettings.useMutation({ onSuccess: () => { void status.refetch(); setSaved(true); setTimeout(() => setSaved(false), 2500); } });
  const preview = trpc.voice.previewCall.useQuery(undefined, { enabled: false });
  const allowed = useFeatureAllowed("voiceAgent");
  const [greeting, setGreeting] = useState("");
  const [businessInfo, setBusinessInfo] = useState("");
  const [agentMode, setAgentMode] = useState<"voicemail" | "ai">("voicemail");
  const [transferNumber, setTransferNumber] = useState("");
  const [language, setLanguage] = useState<VoiceLanguageOptionCode>("en");
  const [saved, setSaved] = useState(false);
  const lineData = line.data;
  useEffect(() => {
    const d = status.data?.settings;
    if (d && !greeting) { setGreeting(d.greeting); setBusinessInfo(d.businessInfo); setAgentMode(d.agentMode === "ai" ? "ai" : "voicemail"); setTransferNumber(d.transferNumber ?? ""); setLanguage(normalizeLanguageOption(d.language)); }
  }, [status.data, greeting]);
  const voiceState = status.data;
  return (
    <>
    <section className="rounded-lg border border-[#D4922A]/25 bg-[#D4922A]/5 p-4">
      <div className="flex gap-3"><Phone className="mt-0.5 h-5 w-5 flex-shrink-0 text-[var(--brand-amber-ink)]" />
        <div className="flex-1">
          <h2 className="text-sm font-bold text-[var(--foreground)]">AI Voice Receptionist</h2>
          <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">
            Answers your business line, captures voice leads, and takes messages after hours. Connect your own Twilio account so Twilio bills your business directly, or use the future prepaid TrueAxis-managed option. Voice minutes are never silently included in a TrueAxis plan.
          </p>
          <p className="mt-2 text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">
            {voiceState?.state === "ai_ready" ? `AI mode ready (line ${voiceState.fromNumber ?? "via Twilio"}).`
              : voiceState?.state === "voicemail_only" ? "Twilio configured. Voicemail mode is live; AI conversation needs the LLM key."
              : "Needs Twilio env vars before calls can be answered."}
            {voiceState ? ` ${voiceState.totalCalls} call${voiceState.totalCalls === 1 ? "" : "s"} answered so far.` : ""}
          </p>
          {voiceState?.byoWebhook && <div className="mt-3 rounded-lg border border-[#1B2D4F]/15 bg-white p-3">
            <p className="text-xs font-bold text-[var(--foreground)]">Connect an existing Twilio number</p>
            <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">In Twilio Console → Phone Numbers → your number → Voice configuration, set the incoming call webhook to this URL using HTTP POST. Twilio bills your account directly.</p>
            <div className="mt-2 flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded bg-[var(--background)] px-2 py-1.5 text-[10px] text-[var(--foreground)]">{voiceState.byoWebhook.answer}</code><Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(voiceState.byoWebhook.answer); toast.success("Voice webhook URL copied."); }}>Copy</Button></div>
            <p className="mt-2 text-[11px] text-[color-mix(in oklab, var(--foreground) 55%, transparent)]">Fallback URL: <code>{voiceState.byoWebhook.fallback}</code></p>
          </div>}
          {calls.data && calls.data.length > 0 && <ul className="mt-2 space-y-1">{calls.data.slice(0, 5).map(c => <li key={c.id} className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{new Date(c.startedAt).toLocaleString()} &middot; {c.fromNumber || "unknown"} &middot; {c.outcome}</li>)}</ul>}
          <div className="mt-3 rounded-lg border border-[#D4922A]/25 bg-white p-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--brand-amber-ink)]">Your business line</h3>
            {lineData?.line ? (
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[var(--foreground)]">{lineData.line.phoneNumber}
                  <span className="ml-2 text-xs font-normal text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{lineData.minutesUsed} provider minutes used this month; provider charges are customer-funded</span>
                </p>
                <Button size="sm" variant="outline" onClick={() => setConfirmRelease(true)} disabled={releaseLine.isPending} className="border-[color-mix(in oklab, var(--foreground) 20%, transparent)] text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Release number</Button>
              </div>
            ) : lineData && !lineData.available ? (
              <p className="mt-1.5 text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Managed lines aren&rsquo;t turned on for this deployment yet — the operator must connect Twilio and set the public URL. Meanwhile, you can point any existing phone number&rsquo;s webhook at <code className="rounded bg-[var(--background)] px-1">/api/voice/answer?u={lineData.line === null ? "your user id" : ""}</code>.</p>
            ) : lineData && lineData.minutesIncluded === 0 ? (
              <p className="mt-1.5 text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Managed TrueAxis lines are not included in any plan. Connect your own Twilio number above, or use the future prepaid managed option once provider pricing and funding controls are activated.</p>
            ) : (
              <div className="mt-1.5 flex flex-wrap items-end gap-2">
                <label htmlFor="voice-area" className="text-xs font-semibold text-[var(--foreground)]">Area code
                  <input id="voice-area" value={areaCode} onChange={e => setAreaCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))} inputMode="numeric" placeholder="optional" className="mt-1 block w-24 rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-2 py-1.5 text-xs font-normal outline-none focus:ring-2 focus:ring-[#D4922A]/35" />
                </label>
                <Button size="sm" onClick={() => requestLine.mutate(areaCode ? { areaCode } : {})} disabled={requestLine.isPending} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">{requestLine.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add a business line"}</Button>
                <span className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Managed line provisioning is not active yet. Connect your own Twilio number above; TrueAxis will not create provider liability without prepaid funding controls.</span>
              </div>
            )}
            {requestLine.error && <p className="mt-1.5 text-xs text-rose-700">{requestLine.error.message}</p>}
          </div>
          <label htmlFor="voice-greeting" className="mt-3 block text-sm font-semibold text-[var(--foreground)]">Greeting spoken to callers
            <textarea id="voice-greeting" value={greeting} onChange={e => setGreeting(e.target.value)} rows={2} className="mt-1.5 block w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-[#D4922A]/35" />
          </label>
          <label htmlFor="voice-info" className="mt-2 block text-sm font-semibold text-[var(--foreground)]">Business info the agent may quote (hours, services, service area)
            <textarea id="voice-info" value={businessInfo} onChange={e => setBusinessInfo(e.target.value)} rows={3} className="mt-1.5 block w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-[#D4922A]/35" />
          </label>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label htmlFor="voice-transfer" className="block text-sm font-semibold text-[var(--foreground)]">Press-zero transfer number
              <input id="voice-transfer" value={transferNumber} onChange={e => setTransferNumber(e.target.value.trim().slice(0, 32))} placeholder="+15551234567 (optional)" className="mt-1.5 block w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-[#D4922A]/35" />
              <span className="mt-1 block text-xs font-normal text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Callers press 0 to reach a person. Empty = honest voicemail instead.</span>
            </label>
            <label htmlFor="voice-language" className="block text-sm font-semibold text-[var(--foreground)]">Call language
              <select id="voice-language" value={language} onChange={e => setLanguage(normalizeLanguageOption(e.target.value))} className="mt-1.5 block w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-[#D4922A]/35">
                {VOICE_LANGUAGE_OPTIONS.map(o => <option key={o.code} value={o.code}>{o.label}</option>)}
              </select>
              <span className="mt-1 block text-xs font-normal text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">The receptionist answers and speaks this language. Callers can also press 9 mid-call to switch between all ten languages.</span>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => save.mutate({ greeting: greeting.trim() || "Thanks for calling! How can I help you today?", businessInfo, agentMode: allowed === false ? "voicemail" : agentMode, transferNumber, language })}
              disabled={save.isPending || greeting.trim().length < 10} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}</Button>
            <Button size="sm" variant="outline" onClick={() => preview.refetch()} disabled={preview.isFetching} className="border-[#D4922A]/40 text-[var(--brand-amber-ink)]">Preview spoken TwiML</Button>
            {saved && <span className="text-xs font-semibold text-emerald-700">Saved</span>}
          </div>
          {allowed === false && <p className="mt-2 rounded-lg bg-[var(--background)] px-3 py-2 text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">AI conversation mode is a Pro-plan feature. Voicemail answering stays available on every plan.</p>}
          {allowed === true && <div className="mt-2 flex items-center gap-2">
            <label htmlFor="voice-mode" className="text-xs font-semibold text-[var(--foreground)]">Mode</label>
            <select id="voice-mode" value={agentMode} onChange={e => setAgentMode(e.target.value === "ai" ? "ai" : "voicemail")} className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-2 py-1 text-xs">
              <option value="voicemail">Voicemail only</option>
              <option value="ai">AI receptionist (Pro)</option>
            </select>
          </div>}
          {preview.data && <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-[#1C2333] p-3 text-[10px] leading-4 text-[#D7E4E4]">{preview.data.twiml}</pre>}
        </div>
      </div>
    </section>

    <ConfirmDialog
      open={confirmRelease}
      onOpenChange={setConfirmRelease}
      title="Release this number?"
      description="Your customers will lose this line immediately. Any caller will hear a carrier disconnect until you provision a new number."
      onConfirm={() => releaseLine.mutate()}
      confirmLabel="Release"
    />
    </>
  );
}

function PushNotificationsCard() {
  const utils = trpc.useUtils();
  const { data: pushStatus } = trpc.push.status.useQuery();
  const { data: vapid } = trpc.push.vapidPublicKey.useQuery();
  const subscribe = trpc.push.subscribe.useMutation({
    onSuccess: () => { void utils.push.status.invalidate(); toast.success("Push notifications enabled on this device."); },
    onError: e => toast.error(e.message),
  });
  const unsubscribe = trpc.push.unsubscribe.useMutation({
    onSuccess: () => { void utils.push.status.invalidate(); toast.info("Push notifications disabled on this device."); },
    onError: e => toast.error(e.message),
  });
  const sendTest = trpc.push.sendTest.useMutation({
    onSuccess: r => r.sent > 0 ? toast.success(`Test notification delivered to ${r.sent} device(s).`) : toast.error(`Not delivered: ${r.skippedBecause ?? "unknown reason"}`),
    onError: e => toast.error(e.message),
  });

  const supported = typeof navigator !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
  const subscribed = pushStatus?.subscribed ?? false;

  const handleSubscribe = async () => {
    try {
      if (!vapid?.publicKey) { toast.error("Push keys unavailable on the server. Contact support."); return; }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { toast.error("Notification permission was denied in your browser."); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
      const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) { toast.error("Browser returned an incomplete subscription."); return; }
      subscribe.mutate({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        userAgent: navigator.userAgent.slice(0, 255),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not enable push on this device.");
    }
  };

  const handleUnsubscribe = async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribe.mutate({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      } else if (subscribed) {
        // Server knows a device this browser cannot see (e.g. re-installed);
        // it still prunes when delivery fails, so report honestly.
        toast.info("No active browser subscription found; stale entries clean themselves up.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not disable push.");
    }
  };

  return (
    <section className="mb-2">
      <div className="mb-3 flex items-center gap-2"><Bell className="h-4 w-4 text-amber-ink" /><h2 className="text-sm font-bold text-[var(--foreground)]">Notifications</h2></div>
      <article className="flex flex-col rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-[var(--foreground)]">Browser push notifications</h3>
            <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 58.0%, transparent)]">
              Real-time alerts on any device with a browser — new bookings from your website and manually created bookings. Open protocol, no app store, no per-message fees.
            </p>
          </div>
          <StatusBadge status={subscribed ? "connected" : supported ? "needs_configuration" : "unavailable"} />
        </div>
        {!supported && <p className="mt-3 rounded-lg bg-[var(--background)] px-3 py-2 text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">This browser does not support web push. iOS/iPadOS requires the app installed to the Home Screen first.</p>}
        <div className="mt-auto flex gap-2 pt-4">
          {subscribed ? (
            <>
              <Button size="sm" variant="outline" onClick={() => sendTest.mutate()} disabled={sendTest.isPending} className="flex-1 border-[#D4922A]/40 text-[var(--brand-amber-ink)]" aria-label="Send a test push notification to this device">Send test notification</Button>
              <Button size="sm" variant="outline" onClick={handleUnsubscribe} disabled={unsubscribe.isPending} className="border-rose-200 text-rose-700 hover:bg-rose-50" aria-label="Disable push notifications on this device">Disable</Button>
            </>
          ) : (
            <Button size="sm" onClick={handleSubscribe} disabled={!supported || subscribe.isPending} className="w-full bg-[#1C2333] text-white hover:bg-[#2c3d56]" aria-label="Enable push notifications on this device">
              {supported ? "Enable on this device" : "Not supported in this browser"}
            </Button>
          )}
        </div>
      </article>
    </section>
  );
}

function DeliveryHealthCard() {
  const utils = trpc.useUtils();
  const { data: items, isLoading, isFetching } = trpc.integrations.deliveryHealth.useQuery();
  const styles: Record<string, string> = { ready: "bg-emerald-50 text-emerald-700", attention: "bg-amber-50 text-amber-800", not_configured: "bg-slate-100 text-slate-600" };
  const labels: Record<string, string> = { ready: "Working", attention: "Needs attention", not_configured: "Not set up" };
  const formatWhen = (value: string | Date | null) => value ? new Date(value).toLocaleString() : null;

  return <section aria-labelledby="delivery-health-heading">
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-amber-ink" /><h2 id="delivery-health-heading" className="text-sm font-bold text-[var(--foreground)]">Delivery health</h2></div>
      <Button size="sm" variant="outline" onClick={() => void utils.integrations.deliveryHealth.invalidate()} disabled={isFetching} className="border-[color-mix(in oklab, var(--foreground) 14%, transparent)] text-[var(--foreground)]">{isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Refresh"}</Button>
    </div>
    <p className="mb-3 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">What each connector last did. This view is read-only and never sends, retries, or changes provider state.</p>
    {isLoading ? <div className="h-40 animate-pulse rounded-lg bg-slate-100" /> : (
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {(items ?? []).map(item => <article key={item.id} className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-bold text-[var(--foreground)]">{item.label}</h3>
            <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${styles[item.state]}`}>{labels[item.state]}</span>
          </div>
          <p className="mt-2 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{item.detail}</p>
          {formatWhen(item.lastSuccessAt) && <p className="mt-2 text-[11px] text-[color-mix(in oklab, var(--foreground) 55%, transparent)]">Last success: {formatWhen(item.lastSuccessAt)}</p>}
          {formatWhen(item.lastAttemptAt) && <p className="text-[11px] text-[color-mix(in oklab, var(--foreground) 55%, transparent)]">Last attempt: {formatWhen(item.lastAttemptAt)}</p>}
          {item.lastError && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">Last error: {item.lastError}</p>}
        </article>)}
      </div>
    )}
  </section>;
}

export default function IntegrationHub({ onOpenSettings }: { onOpenSettings: () => void }) {
  const utils = trpc.useUtils();
  const { data: connections = [], isLoading } = trpc.integrations.list.useQuery();
  const [selected, setSelected] = useState<Provider | null>(null);
  const [note, setNote] = useState("");
  const prepare = trpc.integrations.prepare.useMutation({
    onSuccess: () => { void utils.integrations.list.invalidate(); setSelected(null); setNote(""); toast.success("Connection readiness recorded. Provider authorization is still required."); },
    onError: error => toast.error(error.message),
  });
  const disconnect = trpc.integrations.disconnect.useMutation({
    onSuccess: () => { void utils.integrations.list.invalidate(); toast.success("Local connection state removed."); },
    onError: error => toast.error(error.message),
  });
  const smsStatus = trpc.sms.status.useQuery();
  const qboDemand = trpc.integrations.quickBooksSyncDemand.useQuery();
  const qboRequest = trpc.integrations.requestQuickBooksSync.useMutation({
    onSuccess: result => { void utils.integrations.quickBooksSyncDemand.invalidate(); toast.success(result.alreadyRequested ? "Your request was already counted." : "Counted. Native QuickBooks sync ships when 10+ paying companies ask."); },
    onError: error => toast.error(error.message),
  });
  const [smsTestOpen, setSmsTestOpen] = useState(false);
  const [smsTestTo, setSmsTestTo] = useState("");
  const smsTest = trpc.sms.sendTest.useMutation({
    onSuccess: result => {
      setSmsTestOpen(false);
      setSmsTestTo("");
      toast.success(result.mode === "twilio"
        ? `Test SMS sent via Twilio (sid ${result.id}). Check the phone.`
        : "SMS is in console mode — set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER to send live messages. The test message was logged to the server console.");
    },
    onError: error => toast.error(error.message),
  });

  const selectedConnection = useMemo(() => connections.find(connection => connection.provider === selected), [connections, selected]);
  const groups = useMemo(() => Object.entries(connections.reduce<Record<string, typeof connections>>((result, connection) => {
    (result[connection.category] ??= []).push(connection);
    return result;
  }, {})), [connections]);

  if (isLoading) return <div className="h-[480px] rounded-lg bg-slate-100 animate-pulse" />;

  return <div className="space-y-6">
    <header><p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-ink">Ecosystem</p><h1 className="mt-1 text-2xl font-bold text-[var(--foreground)]">Integration Hub</h1><p className="mt-1 max-w-2xl text-sm text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">A single, truthful view of the tools around your business. A provider is marked connected only after an authorized integration path confirms it.</p></header>

    <section className="rounded-lg border border-[#D4922A]/25 bg-[#D4922A]/5 p-4"><div className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 flex-shrink-0 text-[var(--brand-amber-ink)]" /><div><h2 className="text-sm font-bold text-[var(--foreground)]">Connection-state integrity</h2><p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">This hub never accepts a manual “connected” claim. Google Calendar is derived from its secure authorization record. Other entries remain in readiness states until their provider flow is implemented and verified with the owner’s account.</p></div></div></section>

    <DeliveryHealthCard />
    <PushNotificationsCard />
  <VoiceReceptionistCard />
    <StripeConnectCard />
    <CustomerTwilioCard />

    <div className="space-y-6">{groups.map(([category, group]) => {
      const meta = categoryMeta[category as Category];
      const Icon = meta.icon;
      return <section key={category}><div className="mb-3 flex items-center gap-2"><Icon className="h-4 w-4 text-amber-ink" /><h2 className="text-sm font-bold text-[var(--foreground)]">{meta.label}</h2></div><div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">{group.map(connection => <article key={connection.provider} className="flex flex-col rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-bold text-[var(--foreground)]">{connection.name}</h3><p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 58.0%, transparent)]">{connection.description}</p></div><StatusBadge status={connection.status} /></div>{connection.configurationNote && <p className="mt-3 rounded-lg bg-[var(--background)] px-3 py-2 text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Readiness note: {connection.configurationNote}</p>}{connection.provider === "twilio" && <div className="mt-3 rounded-lg bg-[var(--background)] px-3 py-2"><p className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{smsStatus.data?.configured ? `SMS delivery: live via Twilio (${smsStatus.data.from})` : "SMS is paused until you connect your own Twilio account or add prepaid communications credit."}</p><Button size="sm" variant="outline" onClick={() => setSmsTestOpen(true)} disabled={smsTest.isPending} className="mt-2 w-full border-[#D4922A]/40 text-[var(--brand-amber-ink)]" aria-label="Send a test SMS to verify Twilio">Send test SMS</Button></div>}{connection.provider === "quickbooks" && <div className="mt-3 rounded-lg bg-[var(--background)] px-3 py-2"><p className="text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{qboDemand.data ? `${qboDemand.data.payingRequests} of ${qboDemand.data.threshold} paying companies have asked for native sync. QuickBooks-format CSV export works today in Invoices → Accounting export — no request needed.` : "QuickBooks-format CSV export works today in Invoices → Accounting export."}</p><Button size="sm" variant="outline" onClick={() => qboRequest.mutate()} disabled={qboRequest.isPending || Boolean(qboDemand.data?.myRequest)} className="mt-2 w-full border-[#D4922A]/40 text-[var(--brand-amber-ink)]" aria-label="Register this company's request for native QuickBooks sync">{qboDemand.data?.myRequest ? "Sync requested — counted" : qboRequest.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request native sync"}</Button></div>}<div className="mt-auto pt-4">{connection.isProviderAuthorized ? <div className="flex gap-2"><Button size="sm" variant="outline" onClick={onOpenSettings} className="flex-1 border-[#D4922A]/40 text-[var(--brand-amber-ink)]"><ExternalLink className="mr-1 h-3.5 w-3.5" /> Manage</Button><Button size="sm" variant="outline" onClick={() => disconnect.mutate({ provider: connection.provider as Provider })} disabled={disconnect.isPending} className="border-rose-200 text-rose-700 hover:bg-rose-50" aria-label={`Disconnect ${connection.name}`}><XCircle className="h-3.5 w-3.5" /></Button></div> : connection.provider === "google_calendar" && connection.availability === "available_now" ? <Button size="sm" onClick={onOpenSettings} className="w-full bg-[#1C2333] text-white hover:bg-[#2c3d56]"><ExternalLink className="mr-1 h-3.5 w-3.5" /> Authorize in Settings</Button> : <Button size="sm" variant="outline" onClick={() => { setSelected(connection.provider as Provider); setNote(connection.configurationNote ?? ""); }} className="w-full border-[#D4922A]/40 text-[var(--brand-amber-ink)]">{connection.status === "needs_configuration" ? "Update readiness" : "Prepare connection"}</Button>}</div></article>)}</div></section>;
    })}</div>

    <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) { setSelected(null); setNote(""); } }}><DialogContent className="max-w-lg bg-white"><DialogHeader><DialogTitle className="text-[var(--foreground)]">Prepare {selectedConnection?.name} connection</DialogTitle></DialogHeader><div className="space-y-3 py-2"><p className="text-sm text-[color-mix(in oklab, var(--foreground) 64%, transparent)]">Record internal readiness for this provider. This does not submit credentials, authorize the provider, or claim a live connection.</p><label className="block text-sm font-semibold text-[var(--foreground)]">Readiness note <span className="font-normal text-[color-mix(in oklab, var(--foreground) 48%, transparent)]">(optional)</span><textarea value={note} onChange={event => setNote(event.target.value)} maxLength={1000} rows={4} placeholder="Example: account owner is deciding which workspace to authorize" className="mt-1.5 block w-full resize-none rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[#D4922A]/35" /></label></div><DialogFooter><Button variant="outline" onClick={() => setSelected(null)}>Cancel</Button><Button onClick={() => selected && prepare.mutate({ provider: selected, configurationNote: note.trim() || undefined })} disabled={prepare.isPending} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">{prepare.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save readiness"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={smsTestOpen} onOpenChange={open => { if (!open) setSmsTestOpen(false); }}><DialogContent className="max-w-sm bg-white"><DialogHeader><DialogTitle className="text-[var(--foreground)]">Send a test SMS</DialogTitle></DialogHeader><div className="space-y-3 py-2"><p className="text-sm text-[color-mix(in oklab, var(--foreground) 64%, transparent)]">Enter your own phone number to verify SMS delivery end to end. In console mode the message is logged server-side instead of being sent.</p><label htmlFor="sms-test-to" className="block text-sm font-semibold text-[var(--foreground)]">Your phone number<input id="sms-test-to" type="tel" value={smsTestTo} onChange={event => setSmsTestTo(event.target.value)} placeholder="+1 512 555 0100" className="mt-1.5 block w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[#D4922A]/35" /></label></div><DialogFooter><Button variant="outline" onClick={() => setSmsTestOpen(false)}>Cancel</Button><Button onClick={() => smsTestTo.trim() && smsTest.mutate({ to: smsTestTo.trim() })} disabled={smsTest.isPending || smsTestTo.trim().length < 7} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">{smsTest.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send test"}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = { connected: "bg-emerald-50 text-emerald-700", needs_configuration: "bg-amber-50 text-amber-800", provider_setup_required: "bg-amber-50 text-amber-800", error: "bg-rose-50 text-rose-700", not_connected: "bg-slate-100 text-slate-600" };
  const text: Record<string, string> = { connected: "Connected", needs_configuration: "Needs setup", provider_setup_required: "Needs setup", error: "Needs attention", not_connected: "Not connected" };
  return <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${styles[status] ?? styles.not_connected}`}>{text[status] ?? "Not connected"}</span>;
}

function TerminalStatus() {
  const { data: terminal } = trpc.terminal.status.useQuery();
  if (!terminal) return null;
  if (!terminal.connected) return <p className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Connect your Stripe account in the card above first. Tap to Pay unlocks after your connected account is approved for Stripe Terminal.</p>;
  return <p className="text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{terminal.chargesEnabled ? "Your connected account accepts charges. Register your reader in your Stripe dashboard (Terminal → Readers), then use in-person checkout from this workspace." : "Charges are pending on your connected account. Tap to Pay unlocks once Stripe finishes your account review."} {terminal.inAppReaderCheckout}</p>;
}
