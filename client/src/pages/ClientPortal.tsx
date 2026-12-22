import { useParams, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { getClientNextStep } from "@shared/clientPortalClarity";
import { buildClientProofTimeline } from "@shared/clientProofTimeline";
export { getClientNextStep } from "@shared/clientPortalClarity";
import { useState, useEffect, useRef } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FileText, Calendar, DollarSign, CheckCircle, Clock, AlertCircle, CreditCard, User, Mail, Phone, Building2, Camera, X, ChevronLeft, ChevronRight, ImageOff, MessageCircle, Send, Upload, Loader2, BriefcaseBusiness, ClipboardCheck, Target, ArrowRight } from "lucide-react";
import { toast } from "sonner";

// Normalize booking date strings: ISO "2026-08-01" → "Aug 1, 2026", already-formatted strings pass through
function formatBookingDate(d: string): string {
  if (!d) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, m, day] = d.split("-").map(Number);
    return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }
  return d;
}
// Normalize booking time strings: 24h "14:00" → "2:00 PM", 12h strings pass through
function formatBookingTime(t: string): string {
  if (!t) return "—";
  const m24 = t.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    let h = parseInt(m24[1], 10);
    const min = m24[2];
    const ampm = h >= 12 ? "PM" : "AM";
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    return `${h}:${min} ${ampm}`;
  }
  return t;
}

function bookingTimeToMinutes(t: string): number | null {
  const h24 = t.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (h24) {
    const h = Number(h24[1]);
    const m = Number(h24[2]);
    return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? h * 60 + m : null;
  }
  const match = t.trim().match(/^(1[0-2]|[1-9]):([0-5]\d) (AM|PM)$/i);
  if (!match) return null;
  const hour = Number(match[1]);
  const suffix = match[3].toUpperCase();
  const normalizedHour = suffix === "AM" ? (hour === 12 ? 0 : hour) : (hour === 12 ? 12 : hour + 12);
  return normalizedHour * 60 + Number(match[2]);
}

function formatPortalDate(value: Date | string | null | undefined, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, options);
}

function formatPortalTimestamp(value: Date | string | null | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function isSafePortalAssetUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || (import.meta.env.DEV && url.protocol === "http:");
  } catch {
    return false;
  }
}

function isSafeImageUrl(value: unknown): value is string {
  return isSafePortalAssetUrl(value);
}

function statusBadge(status: string) {
  const map: Record<string, { label: string; color: string }> = {
    draft:     { label: "Draft",     color: "bg-gray-100 text-gray-600" },
    sent:      { label: "Sent",      color: "bg-blue-100 text-blue-700" },
    paid:      { label: "Paid",      color: "bg-green-100 text-green-700" },
    overdue:   { label: "Overdue",   color: "bg-red-100 text-red-700" },
    scheduled: { label: "Scheduled", color: "bg-blue-100 text-blue-700" },
    completed: { label: "Completed", color: "bg-green-100 text-green-700" },
    cancelled: { label: "Cancelled", color: "bg-gray-100 text-gray-600" },
    no_show:   { label: "No Show",   color: "bg-orange-100 text-orange-700" },
    lead: { label: "Planning", color: "bg-slate-100 text-slate-700" },
    quoted: { label: "Quote Ready", color: "bg-violet-100 text-violet-700" },
    approved: { label: "Approved", color: "bg-blue-100 text-blue-700" },
    in_progress: { label: "In Progress", color: "bg-indigo-100 text-indigo-700" },
    awaiting_client: { label: "Your Input Needed", color: "bg-orange-100 text-orange-700" },
    changes_requested: { label: "Changes Requested", color: "bg-amber-100 text-amber-800" },
    en_route: { label: "On the way", color: "bg-amber-100 text-amber-800" },
  };
  const s = map[status] ?? { label: status, color: "bg-gray-100 text-gray-600" };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${s.color}`}>
      {s.label}
    </span>
  );
}

type PhotoType = "estimate" | "wip" | "finished";
const PORTAL_RESCHEDULE_TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"];

export default function ClientPortal() {
  const params = useParams<{ token: string }>();
  const token = params.token ?? "";
  const [location] = useLocation();
  const [payingId, setPayingId] = useState<number | null>(null);
  const [photoTab, setPhotoTab] = useState<PhotoType>("estimate");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState<{ bookingId: number } | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const [portalPhotoUploading, setPortalPhotoUploading] = useState(false);
  const [manageBookingId, setManageBookingId] = useState<number | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  const [approvalNotes, setApprovalNotes] = useState<Record<number, string>>({});
  const portalPhotoInputRef = useRef<HTMLInputElement>(null);
  const handledPaymentReturn = useRef(false);



  const { data, isLoading, error, refetch: refetchPortal } = trpc.portal.view.useQuery(
    { token },
    { enabled: !!token, retry: false }
  );

  // Check if redirected back from successful payment — runs on mount, right
  // after a Stripe return carries ?payment_returned=1. refetchPortal is a
  // stable React Query refetch, so it does not cause re-runs.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("payment_returned") === "1" && !handledPaymentReturn.current) {
      handledPaymentReturn.current = true;
      toast.success("Payment submitted. Refreshing the webhook-confirmed invoice status…");
      void refetchPortal();
      // Clean up the non-authoritative return marker.
      url.searchParams.delete("payment_returned");
      window.history.replaceState({}, "", url.toString());
    }
  }, [refetchPortal]);
  const { data: photoData, refetch: refetchPhotos } = trpc.portal.getPhotos.useQuery(
    { token },
    { enabled: !!token, retry: false }
  );

  const { data: jobData, refetch: refetchJobs } = trpc.portal.getJobs.useQuery(
    { token },
    { enabled: !!token, retry: false, refetchInterval: 60_000 }
  );

  const { data: portalDocuments } = trpc.portal.getDocuments.useQuery(
    { token },
    { enabled: !!token, retry: false, refetchInterval: 60_000 }
  );

  const { data: bookingAvailability, refetch: refetchBookingAvailability } = trpc.portal.getBookingAvailability.useQuery(
    { token, bookingId: manageBookingId ?? 0 },
    { enabled: Boolean(token && manageBookingId), retry: false },
  );

  const { data: messages, refetch: refetchMessages } = trpc.portalMsg.listForPortal.useQuery(
    { token },
    { enabled: !!token, retry: false, refetchInterval: 30_000 }
  );

  const payInvoice = trpc.portal.payInvoice.useMutation({
    onSuccess: (result) => {
      if (result.checkoutUrl) {
        window.open(result.checkoutUrl, "_blank");
        toast.success("Redirecting to secure payment...");
      }
      setPayingId(null);
    },
    onError: (err) => {
      toast.error(err.message || "Payment failed. Please try again.");
      setPayingId(null);
    },
  });

  const reschedulePortalBooking = trpc.portal.rescheduleBooking.useMutation({
    onSuccess: async () => {
      await refetchPortal();
      setManageBookingId(null);
      toast.success("Your appointment has been rescheduled.");
    },
    onError: err => toast.error(err.message || "Could not reschedule this appointment."),
  });

  const cancelPortalBooking = trpc.portal.cancelBooking.useMutation({
    onSuccess: async () => {
      await refetchPortal();
      setManageBookingId(null);
      toast.success("Your appointment has been cancelled.");
    },
    onError: err => toast.error(err.message || "Could not cancel this appointment."),
  });

  const respondToApproval = trpc.portal.respondToApproval.useMutation({
    onSuccess: async (result) => {
      await refetchJobs();
      toast.success(result.status === "approved" ? "Approval recorded. Thank you." : "Your change request has been shared with your provider.");
    },
    onError: err => toast.error(err.message || "Your response could not be recorded. Please try again."),
  });

  const sendPortalMessage = trpc.portalMsg.send.useMutation({
    onSuccess: async () => {
      setMessageDraft("");
      await refetchMessages();
      toast.success("Message sent to your provider.");
    },
    onError: (err) => toast.error(err.message || "Your message could not be sent. Please try again."),
  });

  const confirmClientPhoto = trpc.photos.confirmClientUpload.useMutation();

  useEffect(() => {
    if (bookingAvailability?.booking) {
      setRescheduleDate(bookingAvailability.booking.date);
      setRescheduleTime(bookingAvailability.booking.time);
    }
  }, [bookingAvailability?.booking]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const visiblePhotos = (photoData?.photos ?? []).filter(photo => photo.photoType === photoTab && isSafeImageUrl(photo.photoUrl));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxIndex(null);
      if (event.key === "ArrowLeft") setLightboxIndex(index => index !== null && index > 0 ? index - 1 : index);
      if (event.key === "ArrowRight") setLightboxIndex(index => index !== null && index < visiblePhotos.length - 1 ? index + 1 : index);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxIndex, photoData?.photos, photoTab]);

  const handlePortalPhotoUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    if (file.size > 16 * 1024 * 1024) {
      toast.error("Please choose a photo smaller than 16 MB.");
      return;
    }

    setPortalPhotoUploading(true);
    try {
      const payload = new FormData();
      payload.append("file", file);
      payload.append("photoType", "estimate");
      payload.append("portalToken", token);
      const response = await fetch("/api/photos/upload", { method: "POST", body: payload });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Photo upload failed.");
      }
      const { photoUrl, photoKey } = await response.json() as { photoUrl: string; photoKey: string };
      await confirmClientPhoto.mutateAsync({ photoUrl, photoKey, portalToken: token, caption: "Client estimate photo" });
      await refetchPhotos();
      setPhotoTab("estimate");
      toast.success("Estimate photo added for your provider to review.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Photo upload failed. Please try again.");
    } finally {
      setPortalPhotoUploading(false);
      if (portalPhotoInputRef.current) portalPhotoInputRef.current.value = "";
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--muted)] flex items-center justify-center" role="status">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-[#D4922A] border-t-transparent rounded-full animate-spin mx-auto mb-4" aria-hidden="true" />
          <p className="text-gray-600 text-sm">Loading your portal...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex items-center justify-center px-4 py-10">
        <div className="relative max-w-md w-full overflow-hidden rounded-xl border border-[#D4922A]/20 bg-white p-8 text-center shadow-xl shadow-[#1B2D4F]/10 sm:p-10">
          <div className="absolute inset-x-0 top-0 h-1.5 bg-[#D4922A]" />
          <div className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full bg-[#1B2D4F] px-3 py-1.5 text-xs font-bold text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-[#D4922A]" /> TrueAxis HQ Client Portal
          </div>
          <div className="w-14 h-14 bg-[color-mix(in_oklab,var(--destructive)_10%,var(--background))] rounded-lg flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-7 h-7 text-[var(--brand-brick-ink)]" />
          </div>
          <h2 className="text-2xl font-bold text-[var(--foreground)] mb-2">This portal link is no longer active</h2>
          <p className="text-[color-mix(in oklab, var(--foreground) 62%, transparent)] text-sm leading-relaxed">
            It may have expired, been replaced, or been copied incorrectly. Contact your service provider and ask them to send a fresh secure portal link.
          </p>
          <button type="button" onClick={() => { window.location.href = "/"; }} className="mt-6 min-h-11 rounded-xl bg-[#1B2D4F] px-5 text-sm font-bold text-white transition hover:bg-[#243A5E] focus:outline-none focus:ring-2 focus:ring-[#D4922A] focus:ring-offset-2">Return to TrueAxis HQ</button>
          <p className="mt-4 text-xs text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">For your privacy, expired links cannot be restored from this page.</p>
        </div>
      </div>
    );
  }

  const { freelancer, client, invoices, bookings } = data;
  const providerName = freelancer?.businessName || freelancer?.name || "Your Provider";
  const unpaidInvoices = invoices.filter(inv => inv.status === "sent" || inv.status === "overdue");
  // Use the remaining ledger balance so partial payments reduce what the client owes.
  const balanceOf = (inv: { amount: string | number; balanceCents?: number }) =>
    typeof inv.balanceCents === "number" ? inv.balanceCents / 100 : parseFloat(String(inv.amount));
  const totalOutstanding = unpaidInvoices.reduce((sum, inv) => sum + balanceOf(inv), 0);
  const nextStep = getClientNextStep({ unpaidInvoices, bookings, jobs: jobData?.jobs ?? [] });
  const nextStepHref = nextStep.action === "Review invoice" ? "#portal-invoices" : nextStep.action.includes("progress") ? ((jobData?.jobs.length ?? 0) > 0 ? "#portal-jobs" : null) : nextStep.action === "View appointment" ? "#portal-bookings" : null;

  return (
    <div className="min-h-screen bg-[var(--muted)] fade-in-up">
      {/* Header */}
      <header className="bg-[var(--card)] border-b border-[var(--border)] sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {isSafeImageUrl(freelancer?.avatarUrl) ? (
              <img src={freelancer.avatarUrl} alt={providerName} className="w-9 h-9 rounded-full object-cover" />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#D4922A] flex items-center justify-center text-[#221205] font-bold text-sm">
                {providerName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <p className="text-xs text-gray-600 leading-none">Client Portal</p>
              <p className="font-semibold text-gray-900 text-sm leading-tight">{providerName}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-600">Viewing as</p>
            <p className="font-medium text-gray-800 text-sm">{client.name}</p>
          </div>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Next-step clarity banner */}
        <section aria-labelledby="portal-next-step" className={`rounded-xl border p-5 ${nextStep.tone === "urgent" ? "border-rose-200 bg-rose-50" : nextStep.tone === "attention" ? "border-amber-200 bg-amber-50" : nextStep.tone === "progress" ? "border-indigo-200 bg-indigo-50" : "border-emerald-200 bg-emerald-50"}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${nextStep.tone === "urgent" ? "bg-rose-100 text-rose-700" : nextStep.tone === "attention" ? "bg-amber-100 text-amber-700" : nextStep.tone === "progress" ? "bg-indigo-100 text-indigo-700" : "bg-emerald-100 text-emerald-700"}`}><ClipboardCheck className="h-4 w-4" /></div>
              <div><h2 id="portal-next-step" className="text-sm font-bold text-gray-900">{nextStep.title}</h2><p className="mt-1 text-sm leading-relaxed text-gray-700">{nextStep.detail}</p></div>
            </div>
            {nextStepHref ? <a href={nextStepHref} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#D4922A]/40 bg-white px-3 py-2 text-xs font-bold text-[var(--brand-amber-ink)] transition-colors hover:bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">{nextStep.action}<ArrowRight className="h-4 w-4" aria-hidden="true" /></a> : <ArrowRight className="hidden h-5 w-5 shrink-0 text-gray-500 sm:block" aria-hidden="true" />}
          </div>
        </section>

        {/* Outstanding Balance Banner */}
        {totalOutstanding > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <DollarSign className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <p className="font-semibold text-amber-900 text-sm">Outstanding Balance</p>
                <p className="text-amber-700 text-xs">{unpaidInvoices.length} invoice{unpaidInvoices.length !== 1 ? "s" : ""} awaiting payment</p>
              </div>
            </div>
            <p className="text-2xl font-bold text-amber-900">${totalOutstanding.toFixed(2)}</p>
          </div>
        )}

        {/* Client Info Card */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wider mb-4">Your Information</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-center gap-3">
              <User className="w-4 h-4 text-gray-600" />
              <div>
                <p className="text-xs text-gray-600">Name</p>
                <p className="text-sm font-medium text-gray-900">{client.name}</p>
              </div>
            </div>
            {client.email && (
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-gray-600" />
                <div>
                  <p className="text-xs text-gray-600">Email</p>
                  <p className="text-sm font-medium text-gray-900">{client.email}</p>
                </div>
              </div>
            )}
            {client.phone && (
              <div className="flex items-center gap-3">
                <Phone className="w-4 h-4 text-gray-600" />
                <div>
                  <p className="text-xs text-gray-600">Phone</p>
                  <p className="text-sm font-medium text-gray-900">{client.phone}</p>
                </div>
              </div>
            )}
            {client.service && (
              <div className="flex items-center gap-3">
                <Building2 className="w-4 h-4 text-gray-600" />
                <div>
                  <p className="text-xs text-gray-600">Service</p>
                  <p className="text-sm font-medium text-gray-900">{client.service}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Invoices */}
        <section id="portal-invoices" aria-labelledby="portal-invoices-heading" className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
            <FileText className="w-4 h-4 text-amber-ink" />
            <h2 id="portal-invoices-heading" className="font-semibold text-gray-900">Invoices</h2>
            <span className="ml-auto text-xs text-gray-600">{invoices.length} total</span>
          </div>
          {invoices.length === 0 ? (
            <div className="px-6 py-10 text-center text-gray-600 text-sm">No invoices yet.</div>
          ) : (
            <div className="divide-y divide-gray-100">
              {invoices.map((inv) => (
                <div key={inv.id} className="px-6 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="font-medium text-gray-900 text-sm">{inv.invoiceNumber}</span>
                      {statusBadge(inv.status)}
                    </div>
                    <p className="text-xs text-gray-600 truncate">{inv.service || "Professional Services"}</p>
                    {inv.dueDate && (
                      <p className="text-xs text-gray-600 mt-0.5">
                        Due {formatPortalDate(inv.dueDate)}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
                    <span className="font-bold text-gray-900">${((inv.status === "sent" || inv.status === "overdue") ? balanceOf(inv) : parseFloat(String(inv.amount))).toFixed(2)}</span>
                    {(inv.status === "sent" || inv.status === "overdue") && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayingId(inv.id);
                          payInvoice.mutate({
                            token,
                            invoiceId: inv.id,
                            origin: window.location.origin,
                          });
                        }}
                        disabled={payInvoice.isPending && payingId === inv.id}
                        aria-busy={payInvoice.isPending && payingId === inv.id}
                        aria-label={payInvoice.isPending && payingId === inv.id ? "Opening checkout" : `Pay Now — invoice ${inv.invoiceNumber}`}
                        className="flex min-h-9 items-center gap-1.5 bg-[#D4922A] hover:bg-[#d4911c] text-[#221205] text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                      >
                        <CreditCard className="w-3 h-3" aria-hidden="true" />
                        {payInvoice.isPending && payingId === inv.id ? "Opening checkout…" : "Pay Now"}
                      </button>
                    )}
                    {inv.status === "paid" && (
                      <span className="flex items-center gap-1 text-green-600 text-xs font-medium">
                        <CheckCircle className="w-3.5 h-3.5" />
                        Paid {formatPortalDate(inv.paidAt)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Bookings */}
        <section id="portal-bookings" aria-labelledby="portal-bookings-heading" className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-ink" />
            <h2 id="portal-bookings-heading" className="font-semibold text-gray-900">Appointments</h2>
            <span className="ml-auto text-xs text-gray-600">{bookings.length} total</span>
          </div>
          {bookings.length === 0 ? (
            <div className="px-6 py-10 text-center text-gray-600 text-sm">No appointments yet.</div>
          ) : (
            <div className="divide-y divide-gray-100">
              {bookings.map((b) => (
                <div key={b.id} className="px-6 py-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="font-medium text-gray-900 text-sm">{b.service || "Appointment"}</span>
                        {statusBadge(b.status)}
                      </div>
                      <div className="flex items-center gap-3 text-xs text-gray-600">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatBookingDate(b.date)} at {formatBookingTime(b.time)}
                        </span>
                        {b.duration && <span>{b.duration} min</span>}
                      </div>
                    </div>
                    {b.status === "scheduled" && (
                      <button
                        type="button"
                        aria-expanded={manageBookingId === b.id}
                        aria-controls={`manage-booking-${b.id}`}
                        onClick={() => { setManageBookingId(b.id); void refetchBookingAvailability(); }}
                        className="min-h-9 shrink-0 self-start rounded-lg border border-[#D4922A]/35 px-3 py-1.5 text-xs font-semibold text-[var(--brand-amber-ink)] transition-colors hover:bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                      >
                        Manage
                      </button>
                    )}
                  </div>
                  {manageBookingId === b.id && (
                    <div id={`manage-booking-${b.id}`} className="mt-4 rounded-xl border border-[#D4922A]/25 bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] p-4" role="region" aria-label="Manage appointment">
                      <div className="flex items-start justify-between gap-3">
                        <div><p className="text-sm font-semibold text-gray-900">Manage your appointment</p><p className="mt-0.5 text-xs text-gray-600">Choose another available time or cancel this appointment.</p></div>
                        <button type="button" onClick={() => setManageBookingId(null)} className="rounded p-1 text-gray-500 hover:bg-white focus:outline-none focus:ring-2 focus:ring-[#D4922A]" aria-label="Close appointment management"> <X className="h-4 w-4" /> </button>
                      </div>
                      {bookingAvailability ? (
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          <label className="text-xs font-semibold text-gray-700">New date
                            <input type="date" min={new Date().toISOString().slice(0, 10)} value={rescheduleDate} onChange={event => setRescheduleDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#D4922A] focus:outline-none focus:ring-2 focus:ring-[#D4922A]/30" />
                          </label>
                          <label className="text-xs font-semibold text-gray-700">Available time
                            <select value={rescheduleTime} onChange={event => setRescheduleTime(event.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#D4922A] focus:outline-none focus:ring-2 focus:ring-[#D4922A]/30">
                              {(bookingAvailability.schedule?.timeSlots ?? PORTAL_RESCHEDULE_TIMES).map(time => {
                                const unavailable = bookingAvailability.bookedSlots.some(slot => slot.date === rescheduleDate && bookingTimeToMinutes(slot.time) === bookingTimeToMinutes(time));
                                return <option key={time} value={time} disabled={unavailable}>{formatBookingTime(time)}{unavailable ? " — unavailable" : ""}</option>;
                              })}
                            </select>
                          </label>
                          <div className="sm:col-span-2 flex flex-wrap gap-2 pt-1">
                            <button type="button" disabled={!rescheduleDate || !rescheduleTime || reschedulePortalBooking.isPending} onClick={() => reschedulePortalBooking.mutate({ token, bookingId: b.id, date: rescheduleDate, time: rescheduleTime })} className="rounded-lg bg-[#D4922A] px-3 py-2 text-xs font-semibold text-[#221205] transition-colors hover:bg-[#7A5210] hover:text-white disabled:cursor-not-allowed disabled:opacity-60">{reschedulePortalBooking.isPending ? "Saving…" : "Confirm new time"}</button>
                            <button type="button" disabled={cancelPortalBooking.isPending} onClick={() => setCancelConfirm({ bookingId: b.id })} className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-60">{cancelPortalBooking.isPending ? "Cancelling…" : "Cancel appointment"}</button>
                          </div>
                        </div>
                      ) : <div className="mt-4 flex items-center gap-2 text-xs text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading available times…</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {(portalDocuments?.documents.length ?? 0) > 0 && (
          <section className="overflow-hidden rounded-xl border border-sky-100 bg-white" aria-labelledby="shared-documents-heading">
            <div className="flex items-center gap-2 border-b border-sky-100 bg-sky-50/60 px-6 py-4"><FileText className="h-4 w-4 text-sky-700" /><div><h2 id="shared-documents-heading" className="font-semibold text-sky-950">Shared documents</h2><p className="mt-0.5 text-xs text-sky-900">Files your provider has chosen to share with you.</p></div></div>
            <div className="divide-y divide-gray-100">{portalDocuments?.documents.filter(document => isSafePortalAssetUrl(document.fileUrl)).map(document => <a key={document.id} href={document.fileUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-6 py-4 transition-colors hover:bg-sky-50/50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-500"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700"><FileText className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-gray-900">{document.fileName}</span><span className="mt-0.5 block text-xs text-gray-600">{document.mimeType || "Document"}{document.sizeBytes ? ` · ${(document.sizeBytes / 1024).toFixed(0)} KB` : ""}</span></span><ArrowRight className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" /></a>)}</div>
            <p className="border-t border-sky-100 bg-sky-50/40 px-6 py-3 text-[11px] leading-4 text-sky-900">Only documents your provider explicitly shares appear here. Internal documents and operational notes remain private.</p>
          </section>
        )}

        {/* Job Progress Center */}
        {(jobData?.jobs.length ?? 0) > 0 && (
          <section id="portal-jobs" className="bg-white rounded-xl border border-gray-200 overflow-hidden" aria-labelledby="job-progress-heading">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
              <BriefcaseBusiness className="w-4 h-4 text-amber-ink" />
              <div>
                <h2 id="job-progress-heading" className="font-semibold text-gray-900">Your Work Progress</h2>
                <p className="mt-0.5 text-xs text-gray-600">Provider-chosen summaries, milestones, updates, and proof of work in one place.</p>
              </div>
              <span className="ml-auto text-xs text-gray-500">{jobData?.jobs.length} active</span>
            </div>
            <div className="divide-y divide-gray-100">
              {jobData?.jobs.map(job => {
                const completed = job.tasks.filter(task => task.status === "done").length;
                const progress = job.tasks.length ? Math.round((completed / job.tasks.length) * 100) : 0;
                const recentActivity = job.activities.slice(0, 2);
                const proofTimeline = buildClientProofTimeline({ status: job.status, updatedAt: job.updatedAt, activities: job.activities, tasks: job.tasks, photos: job.photos.filter((photo): photo is typeof photo & { photoType: PhotoType } => photo.photoType !== "receipt") });
                return (
                  <article key={job.id} className="p-5 sm:p-6">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-gray-900">{job.title}</p>{statusBadge(job.status)}</div>
                        <p className="mt-1 text-xs font-medium tracking-wide text-[var(--brand-amber-ink)]">{job.jobNumber}</p>
                        {job.clientSummary && <p className="mt-2 text-sm text-gray-600">{job.clientSummary}</p>}
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <p className="text-xs text-gray-500">Target completion</p>
                        <p className="mt-0.5 text-sm font-medium text-gray-800">{job.targetDate ? formatBookingDate(job.targetDate) : "To be confirmed"}</p>
                        {job.proposal && ["sent", "viewed"].includes(job.proposal.status) && (
                          <p className="mt-2 text-xs font-semibold text-[var(--brand-amber-ink)]">Proposal awaiting your review</p>
                        )}
                        {job.proposal?.status === "signed" && <p className="mt-2 text-xs font-semibold text-emerald-700">Proposal approved</p>}
                      </div>
                    </div>
                    <div className="mt-5 grid gap-4 lg:grid-cols-2">
                      <div className="rounded-lg bg-[var(--muted)] p-4">
                        <div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><ClipboardCheck className="h-3.5 w-3.5 text-amber-ink" /> Milestones</span><span className="text-xs font-semibold text-[var(--brand-amber-ink)]">{progress}% complete</span></div><p className="mt-1 text-[11px] leading-4 text-gray-500">Only items your provider has chosen to share appear here.</p>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--muted)]"><div className="h-full rounded-full bg-[#D4922A] transition-all" style={{ width: `${progress}%` }} /></div>
                        {job.tasks.length ? <ul className="mt-3 space-y-2">{job.tasks.slice(0, 4).map(task => <li key={task.id} className="flex items-center gap-2 text-xs text-gray-700"><CheckCircle className={`h-3.5 w-3.5 shrink-0 ${task.status === "done" ? "text-emerald-600" : "text-gray-500"}`} /><span className={task.status === "done" ? "line-through text-gray-500" : ""}>{task.title}</span></li>)}</ul> : <p className="mt-3 text-xs text-gray-500">Your provider will add milestones as work is planned.</p>}
                      </div>
                      <div className="rounded-lg border border-gray-100 p-4">
                        <div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><Target className="h-3.5 w-3.5 text-amber-ink" /> Latest updates</span>{job.photos.length > 0 && <span className="text-[11px] text-gray-500">{job.photos.length} proof photo{job.photos.length === 1 ? "" : "s"}</span>}</div>
                        {recentActivity.length ? <div className="mt-3 space-y-3">{recentActivity.map(activity => <div key={activity.id}><p className="text-xs text-gray-700">{activity.message}</p><p className="mt-0.5 text-[11px] text-gray-500">{formatPortalTimestamp(activity.createdAt)}</p></div>)}</div> : <p className="mt-3 text-xs text-gray-500">Your provider will post updates here as the job moves forward.</p>}
                      </div>
                    </div>
                    {job.visits.length > 0 && <div className="mt-4 rounded-lg border border-teal-100 bg-teal-50/60 p-4"><div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-xs font-semibold text-teal-950"><Calendar className="h-3.5 w-3.5 text-teal-700" /> Upcoming service visits</span><span className="text-[11px] text-teal-800">Shared by your provider</span></div><div className="mt-3 space-y-3">{job.visits.map(visit => <div key={visit.id} className="rounded-lg border border-teal-100 bg-white p-3"><div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-xs font-semibold text-gray-900">{visit.title}</p><p className="mt-0.5 text-xs text-gray-700">{formatPortalTimestamp(visit.scheduledStart)} – {new Date(visit.scheduledEnd).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>{visit.siteLabel && <p className="mt-1 text-xs text-gray-600">Location: {visit.siteLabel}</p>}</div>{statusBadge(visit.status)}</div>{visit.clientUpdate && <p className="mt-2 rounded-md bg-teal-50 px-2.5 py-2 text-xs leading-5 text-teal-950">{visit.clientUpdate}</p>}</div>)}</div><p className="mt-3 text-[11px] leading-4 text-teal-900">Visit sharing shows the planned window and provider-approved update only. It does not show live location, routing, or staff details.</p></div>}
                    {job.approvals.length > 0 && <section className="mt-4 rounded-lg border border-violet-200 bg-violet-50/60 p-4" aria-label="Deliverables needing your review"><div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-xs font-semibold text-violet-950"><ClipboardCheck className="h-3.5 w-3.5 text-violet-700" /> Deliverable review</span><span className="text-[11px] text-violet-800">Shared by your provider</span></div><div className="mt-3 space-y-3">{job.approvals.map(approval => <div key={approval.id} className="rounded-lg border border-violet-100 bg-white p-3"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold text-gray-900">{approval.title}</p>{approval.description && <p className="mt-1 text-xs leading-5 text-gray-700">{approval.description}</p>}</div>{statusBadge(approval.status)}</div>{approval.status === "pending" ? <div className="mt-3"><label className="text-[11px] font-medium text-gray-700" htmlFor={`approval-note-${approval.id}`}>Optional note for your provider</label><textarea id={`approval-note-${approval.id}`} value={approvalNotes[approval.id] ?? ""} onChange={event => setApprovalNotes(current => ({ ...current, [approval.id]: event.target.value }))} maxLength={2000} rows={2} className="mt-1 w-full rounded-md border border-gray-300 px-2.5 py-2 text-xs text-gray-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-200" placeholder="Add context or requested changes" /><div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => respondToApproval.mutate({ token, approvalId: approval.id, response: "approved", note: approvalNotes[approval.id] || undefined })} disabled={respondToApproval.isPending} className="rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-60">Approve</button><button type="button" onClick={() => respondToApproval.mutate({ token, approvalId: approval.id, response: "changes_requested", note: approvalNotes[approval.id] || undefined })} disabled={respondToApproval.isPending} className="rounded-md border border-violet-300 bg-white px-3 py-2 text-xs font-semibold text-violet-900 hover:bg-violet-50 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:ring-offset-2 disabled:opacity-60">Request changes</button></div></div> : <div className="mt-3 rounded-md bg-gray-50 px-2.5 py-2 text-xs text-gray-700">{approval.clientResponse ? <>Your note: {approval.clientResponse}</> : <>Your response was recorded {approval.respondedAt ? formatPortalTimestamp(approval.respondedAt) : ""}.</>}</div>}</div>)}</div><p className="mt-3 text-[11px] leading-4 text-violet-900">Only approval requests your provider chooses to share appear here. Internal job planning and staff details remain private.</p></section>}
                    <div className="mt-4 rounded-lg border border-[#D4922A]/20 bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] p-4">
                      <div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><Clock className="h-3.5 w-3.5 text-amber-ink" /> Proof-of-work timeline</span><span className="text-[11px] text-gray-500">{proofTimeline.length} event{proofTimeline.length === 1 ? "" : "s"}</span></div>
                      {proofTimeline.length ? <ol className="mt-3 space-y-3">{proofTimeline.slice(0, 8).map(item => <li key={item.id} className="flex gap-3"><span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${item.kind === "photo" ? "bg-blue-50 text-blue-600" : item.kind === "milestone" ? "bg-emerald-50 text-emerald-700" : "bg-[#D4922A]/10 text-[var(--brand-amber-ink)]"}`}>{item.kind === "photo" ? <Camera className="h-3 w-3" /> : item.kind === "milestone" ? <CheckCircle className="h-3 w-3" /> : <Target className="h-3 w-3" />}</span><span className="min-w-0"><span className="block text-xs font-semibold text-gray-800">{item.title}</span><span className="mt-0.5 block text-xs text-gray-600">{item.detail}</span><span className="mt-0.5 block text-[11px] text-gray-500">{formatPortalTimestamp(item.occurredAt)}</span></span></li>)}</ol> : <p className="mt-3 text-xs text-gray-500">Your provider will post milestones, updates, and proof here as the job moves forward.</p>}
                    </div>
                    {job.photos.length > 0 && <div className="mt-4 flex gap-2 overflow-x-auto pb-1">{job.photos.slice(0, 5).filter(photo => isSafeImageUrl(photo.photoUrl)).map(photo => <img key={photo.id} src={photo.photoUrl} alt={photo.caption || `${photo.photoType} work proof`} className="h-14 w-14 shrink-0 rounded-md object-cover ring-1 ring-gray-200" loading="lazy" />)}</div>}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Job Photos Gallery */}
        {(() => {
          const allPhotos = photoData?.photos ?? [];
          const tabs: { key: PhotoType; label: string; icon: string }[] = [
            { key: "estimate", label: "Estimate", icon: "📋" },
            { key: "wip",      label: "In Progress", icon: "🔨" },
            { key: "finished", label: "Finished", icon: "✅" },
          ];
          const tabPhotos = allPhotos.filter(p => p.photoType === photoTab && isSafeImageUrl(p.photoUrl));
          const lightboxPhotos = tabPhotos;

          return (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              {/* Header */}
              <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
                <Camera className="w-4 h-4 text-amber-ink" />
                <div><h2 className="font-semibold text-gray-900">Job Photos</h2><p className="mt-0.5 text-[11px] leading-4 text-gray-500">Only proof photos your provider has chosen to share appear here.</p></div>
                <span className="ml-auto text-xs text-gray-500 hidden sm:inline">{allPhotos.length} photo{allPhotos.length !== 1 ? "s" : ""}</span>
                <input
                  ref={portalPhotoInputRef}
                  type="file"
                  aria-label="Share a photo"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handlePortalPhotoUpload(file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => portalPhotoInputRef.current?.click()}
                  disabled={portalPhotoUploading}
                  aria-busy={portalPhotoUploading}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#D4922A] px-3 py-1.5 text-xs font-semibold text-[#221205] transition-colors hover:bg-[#7A5210] hover:text-white disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                >
                  {portalPhotoUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {portalPhotoUploading ? "Uploading" : "Share a photo"}
                </button>
              </div>

              {/* Tabs */}
              <div className="flex border-b border-gray-100" role="tablist" aria-label="Job photo categories">
                {tabs.map(tab => {
                  const count = allPhotos.filter(p => p.photoType === tab.key).length;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={photoTab === tab.key}
                      aria-controls="portal-photo-panel"
                      onClick={() => setPhotoTab(tab.key)}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-3 text-xs font-medium transition-colors relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4922A] ${
                        photoTab === tab.key
                          ? "text-amber-ink border-b-2 border-[#D4922A] -mb-px"
                          : "text-gray-500 hover:text-gray-700"
                      }`}
                    >
                      <span>{tab.icon}</span>
                      <span>{tab.label}</span>
                      {count > 0 && (
                        <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                          photoTab === tab.key ? "bg-[#D4922A] text-[#221205]" : "bg-gray-100 text-gray-600"
                        }`}>{count}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Grid */}
              <div id="portal-photo-panel" role="tabpanel" className="p-4">
                {tabPhotos.length === 0 ? (
                  <div className="py-10 flex flex-col items-center gap-2 text-gray-500">
                    <ImageOff className="w-8 h-8" />
                    <p className="text-sm">
                      {photoTab === "estimate" && "No estimate photos yet. Share one to help your provider prepare an accurate estimate."}
                      {photoTab === "wip" && "No work-in-progress photos yet."}
                      {photoTab === "finished" && "No finished photos yet."}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {tabPhotos.map((photo, idx) => (
                      <button
                        key={photo.id}
                        onClick={() => setLightboxIndex(idx)}
                        className="group relative aspect-square rounded-lg overflow-hidden bg-gray-100 hover:ring-2 hover:ring-[#D4922A] transition-all"
                      >
                        <img
                          src={photo.photoUrl}
                          alt={photo.caption || `${photoTab} photo`}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          loading="lazy"
                        />
                        {photo.caption && (
                          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-2">
                            <p className="text-white text-xs truncate">{photo.caption}</p>
                          </div>
                        )}
                        {photo.uploadedBy === "client" && (
                          <div className="absolute top-1.5 right-1.5 bg-blue-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full">You</div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Lightbox */}
              {lightboxIndex !== null && lightboxPhotos.length > 0 && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Photo viewer"
                  className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
                  onClick={() => setLightboxIndex(null)}
                >
                  <button
                    type="button"
                    aria-label="Close photo viewer"
                    className="absolute top-4 right-4 rounded-full p-1 text-white/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    onClick={() => setLightboxIndex(null)}
                  >
                    <X className="w-7 h-7" />
                  </button>
                  {lightboxIndex > 0 && (
                    <button
                      type="button"
                      aria-label="Previous photo"
                      className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full p-1 text-white/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      onClick={(e) => { e.stopPropagation(); setLightboxIndex(i => (i ?? 1) - 1); }}
                    >
                      <ChevronLeft className="w-9 h-9" />
                    </button>
                  )}
                  {lightboxIndex < lightboxPhotos.length - 1 && (
                    <button
                      type="button"
                      aria-label="Next photo"
                      className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full p-1 text-white/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      onClick={(e) => { e.stopPropagation(); setLightboxIndex(i => (i ?? 0) + 1); }}
                    >
                      <ChevronRight className="w-9 h-9" />
                    </button>
                  )}
                  <div className="max-w-3xl w-full" onClick={e => e.stopPropagation()}>
                    <img
                      src={lightboxPhotos[lightboxIndex].photoUrl}
                      alt={lightboxPhotos[lightboxIndex].caption || "Job photo"}
                      className="w-full max-h-[80vh] object-contain rounded-lg"
                    />
                    {lightboxPhotos[lightboxIndex].caption && (
                      <p className="text-white/80 text-sm text-center mt-3">{lightboxPhotos[lightboxIndex].caption}</p>
                    )}
                    <p className="text-white/50 text-xs text-center mt-1">
                      {lightboxIndex + 1} / {lightboxPhotos.length}
                    </p>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Secure Portal Messages */}
        <section className="bg-white rounded-xl border border-gray-200 overflow-hidden" aria-labelledby="portal-messages-heading">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-amber-ink" />
            <h2 id="portal-messages-heading" className="font-semibold text-gray-900">Messages</h2>
            <span className="ml-auto text-xs text-gray-500">Private conversation with {providerName}</span>
          </div>
          <div className="max-h-80 overflow-y-auto px-4 py-4 space-y-3 bg-gray-50/60" aria-live="polite">
            {!messages || messages.length === 0 ? (
              <div className="py-5 text-center text-sm text-gray-500">
                <MessageCircle className="w-7 h-7 mx-auto mb-2 text-gray-500" />
                Send a message if you have a question about your appointment, invoice, or job photos.
              </div>
            ) : (
              messages.map((message) => {
                const fromClient = message.senderRole === "client";
                return (
                  <div key={message.id} className={`flex ${fromClient ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm ${fromClient ? "bg-[#D4922A] text-[#221205] rounded-br-md" : "bg-white border border-gray-200 text-gray-800 rounded-bl-md"}`}>
                      <p className="whitespace-pre-wrap break-words">{message.body}</p>
                      <p className={`mt-1 text-[10px] ${fromClient ? "text-white/75" : "text-gray-500"}`}>
                        {fromClient ? "You" : providerName} · {formatPortalTimestamp(message.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <form
            className="border-t border-gray-100 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const body = messageDraft.trim();
              if (!body || sendPortalMessage.isPending) return;
              sendPortalMessage.mutate({ token, body });
            }}
          >
            <label htmlFor="portal-message" className="sr-only">Message your provider</label>
            <div className="flex items-end gap-2">
              <textarea
                id="portal-message"
                value={messageDraft}
                onChange={(event) => setMessageDraft(event.target.value.slice(0, 4000))}
                maxLength={4000}
                rows={2}
                placeholder={`Message ${providerName}…`}
                className="min-h-[48px] flex-1 resize-y rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition focus:border-[#D4922A] focus:ring-2 focus:ring-[#D4922A]/20"
              />
              <button
                type="submit"
                disabled={!messageDraft.trim() || sendPortalMessage.isPending}
                aria-label="Send message"
                aria-busy={sendPortalMessage.isPending}
                className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-[#D4922A] px-3.5 text-sm font-semibold text-[#221205] transition-colors hover:bg-[#7A5210] hover:text-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
              >
                {sendPortalMessage.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
            <p className="mt-1.5 text-right text-[11px] text-gray-500">{messageDraft.length}/4,000</p>
          </form>
        </section>

        {/* Provider Contact */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wider mb-4">Contact Your Provider</h2>
          <div className="flex items-center gap-4">
            {isSafeImageUrl(freelancer?.avatarUrl) ? (
              <img src={freelancer.avatarUrl} alt={providerName} className="w-12 h-12 rounded-full object-cover" />
            ) : (
              <div className="w-12 h-12 rounded-full bg-[#D4922A] flex items-center justify-center text-[#221205] font-bold">
                {providerName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <p className="font-semibold text-gray-900">{providerName}</p>
              {freelancer?.email && (
                <a href={`mailto:${freelancer.email}`} className="text-sm text-amber-ink hover:underline flex items-center gap-1">
                  <Mail className="w-3 h-3" />{freelancer.email}
                </a>
              )}
              {freelancer?.phone && (
                <p className="text-sm text-gray-600 flex items-center gap-1 mt-0.5">
                  <Phone className="w-3 h-3" />{freelancer.phone}
                </p>
              )}
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-gray-600 pb-4">
          Powered by <span className="font-semibold text-gray-600">TrueAxis HQ</span>
        </p>
      </div>
      <ConfirmDialog
        open={cancelConfirm !== null}
        onOpenChange={(open) => { if (!open) setCancelConfirm(null); }}
        title="Cancel this appointment?"
        description="This cannot be undone."
        confirmLabel="Cancel appointment"
        onConfirm={() => { const id = cancelConfirm?.bookingId; setCancelConfirm(null); if (id != null) cancelPortalBooking.mutate({ token, bookingId: id }); }}
      />
    </div>
  );
}
