import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Loader2, Phone } from "lucide-react";

const TOPUP_AMOUNTS = [1000, 2500, 5000] as const;
const usd = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export function CustomerTwilioCard() {
  const utils = trpc.useUtils();
  const { data } = trpc.sms.status.useQuery();
  const [accountSid, setAccountSid] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [fromNumber, setFromNumber] = useState("");
  const connect = trpc.sms.connectTwilio.useMutation({
    onSuccess: () => { setAuthToken(""); void utils.sms.status.invalidate(); toast.success("Your Twilio account is connected. Twilio bills you directly."); },
    onError: e => toast.error(e.message),
  });
  const disconnect = trpc.sms.disconnectTwilio.useMutation({
    onSuccess: () => { void utils.sms.status.invalidate(); toast.info("Your BYO Twilio connection was removed."); },
    onError: e => toast.error(e.message),
  });
  const validate = trpc.sms.validateTwilio.useMutation({ onSuccess: result => toast.success(`Twilio connection verified${result.accountName ? ` for ${result.accountName}` : ""}.`), onError: e => toast.error(e.message) });
  const topUp = trpc.sms.createPrepaidCheckout.useMutation({
    onSuccess: result => { if (result.url) window.location.assign(result.url); },
    onError: e => toast.error(e.message),
  });
  const connected = data?.customer.connected;
  const balanceCents = data?.customer.balanceCents ?? 0;
  const monthToDateCents = data?.customer.monthToDateCents ?? 0;
  const monthlyCapCents = data?.customer.monthlyCapCents ?? 2500;
  const priceCents = data?.prepaidPriceCents ?? 3;
  const prepaidActive = data?.customer.mode === "prepaid";
  return <section className="rounded-lg border border-[#1B2D4F]/15 bg-[var(--muted)] p-4">
    <div className="flex gap-3"><Phone className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-pine-ink)]" /><div className="flex-1">
      <h2 className="text-sm font-bold text-[var(--foreground)]">Business SMS: your Twilio account or prepaid credit</h2>
      <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">Connect an existing Twilio account for business SMS. Twilio bills your business directly; TrueAxis does not include provider-paid messages.</p>
      {connected ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2"><p className="text-xs text-[var(--foreground)]">Connected: {data.customer.accountSid} · {data.customer.fromNumber}</p><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => validate.mutate()} disabled={validate.isPending}>Validate</Button><Button size="sm" variant="outline" onClick={() => disconnect.mutate()} disabled={disconnect.isPending} className="border-rose-200 text-rose-700">Disconnect</Button></div></div> : <div className="mt-3 grid gap-2 rounded-lg bg-white p-3 sm:grid-cols-3">
        <input aria-label="Twilio Account SID" value={accountSid} onChange={e => setAccountSid(e.target.value)} placeholder="Account SID (AC...)" className="rounded-lg border px-2 py-2 text-xs" />
        <input aria-label="Twilio Auth Token" type="password" value={authToken} onChange={e => setAuthToken(e.target.value)} placeholder="Auth token" className="rounded-lg border px-2 py-2 text-xs" />
        <input aria-label="Twilio from number" value={fromNumber} onChange={e => setFromNumber(e.target.value)} placeholder="From number (+1...)" className="rounded-lg border px-2 py-2 text-xs" />
        <Button className="sm:col-span-3 bg-[#175537] text-white hover:bg-[#0f3d27]" onClick={() => connect.mutate({ accountSid, authToken, fromNumber })} disabled={connect.isPending || !accountSid || !authToken || !fromNumber}>{connect.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Connect Twilio"}</Button>
      </div>}
      <p className="mt-2 text-[11px] text-[color-mix(in oklab, var(--foreground) 55%, transparent)]">The auth token is encrypted at rest and is never shown after saving.</p>
      <div className="mt-4 rounded-lg border border-[#D4922A]/20 bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] p-3">
        <p className="text-xs font-semibold text-[var(--brand-amber-ink)]">No Twilio account? Use prepaid TrueAxis-managed SMS credit</p>
        <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Prepay SMS credit and TrueAxis sends through its managed Twilio line. Each managed message costs {priceCents}¢. A message is refused before it would exceed your balance or monthly cap. Voice minutes still need your own Twilio account.</p>
        <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-white p-2.5 text-center">
          <div><p className="text-[10px] uppercase tracking-wide text-[var(--muted-foreground)]">Balance</p><p className="text-sm font-bold text-[var(--foreground)]">{usd(balanceCents)}</p></div>
          <div><p className="text-[10px] uppercase tracking-wide text-[var(--muted-foreground)]">Used this month</p><p className="text-sm font-bold text-[var(--foreground)]">{usd(monthToDateCents)}</p></div>
          <div><p className="text-[10px] uppercase tracking-wide text-[var(--muted-foreground)]">Monthly cap</p><p className="text-sm font-bold text-[var(--foreground)]">{usd(monthlyCapCents)}</p></div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {TOPUP_AMOUNTS.map(amount => <Button key={amount} size="sm" variant="outline" className="border-[#D4922A]/40 text-[var(--brand-amber-ink)]" onClick={() => topUp.mutate({ amountCents: amount, origin: window.location.origin })} disabled={topUp.isPending}>{topUp.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : `Add $${amount / 100}`}</Button>)}
          <span className="text-xs text-[color-mix(in oklab, var(--foreground) 58%, transparent)]">{prepaidActive ? "Prepaid SMS is active." : "Adding credit turns on prepaid SMS."}</span>
        </div>
      </div>
    </div></div>
  </section>;
}
