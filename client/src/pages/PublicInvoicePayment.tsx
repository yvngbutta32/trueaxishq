import { useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { CheckCircle2, CreditCard, FileText, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { PublicRecoveryState } from "@/components/PublicRecoveryState";
import { PublicNextSteps } from "@/components/PublicNextSteps";

const money = (value: string | number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value));
const statusLabel = (value: string) => value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : "";
const formatDueDate = (value: string) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export default function PublicInvoicePayment() {
  const { token } = useParams<{ token: string }>();
  const [, navigate] = useLocation();
  const search = useSearch();
  const [startingCheckout, setStartingCheckout] = useState(false);
  const [payChoice, setPayChoice] = useState<"full" | "partial">("full");
  const [partialAmount, setPartialAmount] = useState("");
  const handledPaymentReturn = useRef(false);
  const payment = trpc.invoices.payByToken.useQuery({ token: token ?? "" }, { enabled: Boolean(token), retry: false });
  const createCheckout = trpc.invoices.createStripePaymentForToken.useMutation({
    onError: error => { setStartingCheckout(false); toast.error(error.message || "Unable to start secure payment."); },
  });

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("payment_returned") !== "1" || handledPaymentReturn.current) return;
    handledPaymentReturn.current = true;
    toast.success("Payment submitted. Refreshing the webhook-confirmed invoice status…");
    void payment.refetch();
    params.delete("payment_returned");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, [search, payment]);

  const balanceCents = payment.data?.invoice.balanceCents ?? 0;
  const partialCents = Math.round(Number.parseFloat(partialAmount) * 100);
  const partialValid = Number.isFinite(partialCents) && partialCents >= 50 && partialCents <= balanceCents;
  const selectedCents = payChoice === "full" ? balanceCents : partialValid ? partialCents : 0;
  const remainingAfterCents = Math.max(balanceCents - selectedCents, 0);

  const beginPayment = async () => {
    if (!token || payment.data?.alreadyPaid) return;
    if (payChoice === "partial" && !partialValid) {
      toast.error(partialCents > balanceCents ? "The amount cannot be more than the balance." : "Enter an amount of at least $0.50.");
      return;
    }
    setStartingCheckout(true);
    const result = await createCheckout.mutateAsync({
      token,
      origin: window.location.origin,
      ...(payChoice === "partial" ? { amountCents: partialCents } : {}),
    });
    if (result.checkoutUrl) window.location.assign(result.checkoutUrl);
  };

  if (payment.isLoading) return <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--background)] p-5" role="status" aria-label="Loading invoice"><div className="text-center"><Loader2 className="mx-auto h-9 w-9 animate-spin text-[var(--brand-pine-ink)]" aria-hidden="true" /><p className="mt-3 text-sm text-[var(--foreground-soft)]">Loading invoice…</p></div></div>;
  if (payment.isError || !payment.data) return <PublicRecoveryState eyebrow="TrueAxis HQ payment" title="This payment link is unavailable" description="It may be expired, replaced, or copied incorrectly. Contact the sender for a current secure invoice link." privacyNote="For privacy, unavailable payment links cannot be restored from this page." />;

  const { invoice, alreadyPaid } = payment.data;
  const balance = balanceCents / 100;
  const hasPriorPayments = typeof invoice.paidCents === "number" && invoice.paidCents > 0;
  return <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[var(--background)] px-5 py-10" aria-labelledby="invoice-payment-heading">
    <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: "radial-gradient(circle at 88% 12%, rgba(30,107,69,0.14), transparent 31%), radial-gradient(circle at 8% 88%, rgba(255,107,107,0.09), transparent 28%)" }} />
    <section className="relative w-full max-w-lg overflow-hidden rounded-[1.5rem] border border-[rgba(27,45,79,0.12)] bg-white shadow-[0_24px_70px_rgba(27,45,79,0.14)]">
      <div className="h-1.5 bg-[linear-gradient(90deg,#1E6B45,#C0392B,#1B2D4F)]" />
      <div className="p-7 sm:p-9">
        <div className="flex items-start justify-between gap-4"><div><p className="inline-flex items-center gap-2 rounded-full bg-[#1B2D4F] px-3 py-1.5 text-xs font-bold text-white"><span className="h-1.5 w-1.5 rounded-full bg-[#1E6B45]" aria-hidden="true" />TrueAxis HQ secure invoice</p><h1 id="invoice-payment-heading" className="mt-5 text-2xl font-extrabold tracking-[-0.03em] text-[var(--foreground)]">{alreadyPaid ? "This invoice is paid" : "Review your invoice"}</h1><p className="mt-2 text-sm leading-6 text-[var(--foreground-soft)]">Invoice {invoice.invoiceNumber} for {invoice.clientName}</p></div><div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg ${alreadyPaid ? "bg-emerald-50 text-emerald-700" : "bg-teal-50 text-teal-800"}`}><FileText className="h-6 w-6" aria-hidden="true" /></div></div>
        <div className="mt-7 rounded-lg border border-[#E7E5E4] bg-[var(--muted)] p-5"><div className="flex items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--muted-foreground)]">Amount due</p><p className="mt-1 text-3xl font-extrabold tracking-[-0.04em] text-[var(--foreground)]">{money(balance)}</p>{hasPriorPayments && <p className="mt-1 text-xs text-[var(--foreground-soft)]">Paid so far {money((invoice.paidCents ?? 0) / 100)}. Invoice total {money(invoice.amount)}.</p>}</div>{invoice.status && <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${alreadyPaid ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{alreadyPaid ? "Paid" : statusLabel(invoice.status)}</span>}</div>{invoice.service && <p className="mt-4 border-t border-[#E7E5E4] pt-4 text-sm text-[var(--foreground-soft)]">{invoice.service}</p>}{invoice.dueDate && <p className="mt-3 text-xs text-[var(--muted-foreground)]">Due date: {formatDueDate(invoice.dueDate)}</p>}{invoice.notes && <p className="mt-3 rounded-lg bg-white p-3 text-xs leading-5 text-[var(--foreground-soft)]">{invoice.notes}</p>}</div>
        {alreadyPaid ? <><div role="status" className="mt-6 rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-emerald-950"><div className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" /><p>This invoice is recorded as paid. No further payment is needed.</p></div></div>{payment.data?.bookingUrl && <div className="mt-4"><PublicNextSteps payUrl={null} paid invoiceNumber={invoice.invoiceNumber} bookingUrl={payment.data.bookingUrl} /></div>}</> : <>
          <div className="mt-6 rounded-xl border border-[#E7E5E4] bg-[var(--muted)] p-4">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--muted-foreground)]">Amount to pay today</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setPayChoice("full")} aria-pressed={payChoice === "full"} className={`rounded-lg border px-3 py-2.5 text-left text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B45] ${payChoice === "full" ? "border-[#1B2D4F] bg-[#1B2D4F] text-white" : "border-[#E7E5E4] bg-white text-[var(--foreground)] hover:border-[#1B2D4F]/40"}`}>Pay full balance<span className="mt-0.5 block text-xs font-medium opacity-80">{money(balance)}</span></button>
              <button type="button" onClick={() => setPayChoice("partial")} aria-pressed={payChoice === "partial"} className={`rounded-lg border px-3 py-2.5 text-left text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B45] ${payChoice === "partial" ? "border-[#1B2D4F] bg-[#1B2D4F] text-white" : "border-[#E7E5E4] bg-white text-[var(--foreground)] hover:border-[#1B2D4F]/40"}`}>Pay a partial amount or deposit<span className="mt-0.5 block text-xs font-medium opacity-80">Choose your own amount</span></button>
            </div>
            {payChoice === "partial" && (
              <div className="mt-3">
                <label htmlFor="partial-payment-amount" className="block text-xs font-semibold text-[var(--foreground-soft)]">Amount to pay today ($)</label>
                <input id="partial-payment-amount" type="number" inputMode="decimal" min="0.50" max={balance.toFixed(2)} step="0.01" value={partialAmount} onChange={event => setPartialAmount(event.target.value)} placeholder="Enter a deposit or partial amount" className="mt-1 w-full rounded-lg border border-[#E7E5E4] bg-white px-3 py-2.5 text-sm text-[var(--foreground)] focus:border-[#1B2D4F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B45]" />
                <p className="mt-1.5 text-xs leading-5 text-[var(--foreground-soft)]" aria-live="polite">{partialAmount.trim() === "" ? `Enter an amount between $0.50 and ${money(balance)}. The rest stays due on the invoice.` : partialValid ? `After this payment, you'll owe ${money(remainingAfterCents / 100)}.` : partialCents > balanceCents ? `That is more than the balance of ${money(balance)}.` : "Enter an amount of at least $0.50."}</p>
              </div>
            )}
          </div>
          <button type="button" onClick={() => void beginPayment()} disabled={startingCheckout || createCheckout.isPending || (payChoice === "partial" && !partialValid)} aria-busy={startingCheckout} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1B2D4F] px-5 text-sm font-bold text-white transition hover:bg-[#2a3e63] disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E6B45] focus-visible:ring-offset-2">{startingCheckout ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CreditCard className="h-4 w-4" aria-hidden="true" />}{startingCheckout ? "Opening secure checkout…" : payChoice === "partial" && partialValid ? `Continue to pay ${money(partialCents / 100)}` : `Continue to pay ${money(balance)}`}</button>
          <p className="mt-4 flex gap-2 text-xs leading-5 text-[var(--muted-foreground)]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-pine-ink)]" aria-hidden="true" />Payment status changes only after the payment provider’s verified webhook is processed. This page does not mark an invoice paid by itself. A partial payment leaves the remaining balance due on this invoice.</p>
        </>}
        <button type="button" onClick={() => navigate("/")} className="mt-6 text-xs font-semibold text-[var(--brand-pine-ink)] underline underline-offset-4">Return to TrueAxis HQ</button>
      </div>
    </section>
  </div>;
}
