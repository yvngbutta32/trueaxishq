import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Loader2, Phone } from "lucide-react";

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
  const enablePrepaid = trpc.sms.enablePrepaid.useMutation({ onSuccess: () => { void utils.sms.status.invalidate(); toast.success("Prepaid communications enabled."); }, onError: e => toast.error(e.message) });
  const topup = trpc.sms.createPrepaidCheckout.useMutation({ onSuccess: result => { window.location.href = result.url; }, onError: e => toast.error(e.message) });
  const connected = data?.customer.connected;
  return <section className="rounded-lg border border-[#1B2D4F]/15 bg-[#F8FBFB] p-4">
    <div className="flex gap-3"><Phone className="mt-0.5 h-5 w-5 shrink-0 text-[#175537]" /><div className="flex-1">
      <h2 className="text-sm font-bold text-[var(--foreground)]">Use your own Twilio account</h2>
      <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">Connect an existing Twilio account for business SMS. Twilio bills your business directly; TrueAxis does not include provider-paid messages.</p>
      {connected ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2"><p className="text-xs text-[var(--foreground)]">Connected: {data.customer.accountSid} · {data.customer.fromNumber}</p><Button size="sm" variant="outline" onClick={() => disconnect.mutate()} disabled={disconnect.isPending} className="border-rose-200 text-rose-700">Disconnect</Button></div> : <div className="mt-3 grid gap-2 rounded-lg bg-white p-3 sm:grid-cols-3">
        <input aria-label="Twilio Account SID" value={accountSid} onChange={e => setAccountSid(e.target.value)} placeholder="Account SID (AC...)" className="rounded-lg border px-2 py-2 text-xs" />
        <input aria-label="Twilio Auth Token" type="password" value={authToken} onChange={e => setAuthToken(e.target.value)} placeholder="Auth token" className="rounded-lg border px-2 py-2 text-xs" />
        <input aria-label="Twilio from number" value={fromNumber} onChange={e => setFromNumber(e.target.value)} placeholder="From number (+1...)" className="rounded-lg border px-2 py-2 text-xs" />
        <Button className="sm:col-span-3 bg-[#175537] text-white hover:bg-[#0f3d27]" onClick={() => connect.mutate({ accountSid, authToken, fromNumber })} disabled={connect.isPending || !accountSid || !authToken || !fromNumber}>{connect.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Connect Twilio"}</Button>
      </div>}
      <p className="mt-2 text-[11px] text-[color-mix(in oklab, var(--foreground) 55%, transparent)]">The auth token is encrypted at rest and is never shown after saving.</p>
      <div className="mt-4 rounded-lg border border-[#D4922A]/20 bg-[#FFF9ED] p-3">
        <p className="text-xs font-semibold text-[#8a5e10]">Optional TrueAxis-managed prepaid credit</p>
        <p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">If you do not have Twilio, prepay before any managed provider usage. TrueAxis will not send against an empty balance or beyond the monthly cap. Provider pricing and voice activation remain subject to final configuration.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" onClick={() => enablePrepaid.mutate()} disabled={enablePrepaid.isPending}>Enable prepaid</Button>{[1000, 2500, 5000].map(amount => <Button key={amount} size="sm" variant="outline" onClick={() => topup.mutate({ amountCents: amount as 1000 | 2500 | 5000, origin: window.location.origin })} disabled={topup.isPending}>Add ${amount / 100}</Button>)}<span className="text-xs text-[color-mix(in oklab, var(--foreground) 58%, transparent)]">Balance: ${((data?.customer.balanceCents ?? 0) / 100).toFixed(2)} / month cap ${((data?.customer.monthlyCapCents ?? 2500) / 100).toFixed(2)}</span></div>
      </div>
    </div></div>
  </section>;
}
