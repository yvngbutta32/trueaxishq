import { TRUEAXIS_LOGO_URL } from "@shared/const";
import { useState, useEffect } from "react";
import { useSearch, useParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  Calendar, Clock, User, Mail, MessageSquare, Briefcase,
  CheckCircle, Zap, ArrowLeft, Loader2, Download, ExternalLink,
  CalendarDays, Sparkles, Camera, Upload, X, CreditCard, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublicRecoveryState } from "@/components/PublicRecoveryState";
import { DEFAULT_PUBLIC_BOOKING_SCHEDULE, DEFAULT_PUBLIC_BOOKING_SERVICES, doPublicBookingIntervalsOverlap, PUBLIC_BOOKING_TIME_SLOTS } from "@shared/publicBookingRules";

// ─── .ics calendar file generator ────────────────────────────────────────────
function generateICS({
  title, description, date, time, durationMins, organizerName, organizerEmail, attendeeEmail, attendeeName, whiteLabel,
}: {
  title: string; description: string; date: string; time: string;
  durationMins: number; organizerName: string; organizerEmail: string;
  attendeeEmail: string; attendeeName: string; whiteLabel: boolean;
}): string {
  // Parse date (YYYY-MM-DD or "Mon Apr 14, 2026") and time ("2:00 PM")
  const parseDateTime = (dateStr: string, timeStr: string): Date => {
    // Try ISO format first
    const isoMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoMatch) {
      const [, y, m, d] = isoMatch;
      const t = parseTime12(timeStr);
      return new Date(`${y}-${m}-${d}T${t}:00`);
    }
    // Try "Mon Apr 14, 2026" format
    const parsed = new Date(`${dateStr} ${timeStr}`);
    if (!isNaN(parsed.getTime())) return parsed;
    // Fallback: tomorrow
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    return tomorrow;
  };

  const parseTime12 = (t: string): string => {
    const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (!m) return "09:00";
    let h = parseInt(m[1], 10);
    const min = m[2];
    const ampm = m[3].toUpperCase();
    if (ampm === "PM" && h !== 12) h += 12;
    if (ampm === "AM" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${min}`;
  };

  const formatICSDate = (d: Date): string => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  };

  const start = parseDateTime(date, time);
  const end = new Date(start.getTime() + durationMins * 60 * 1000);
  const now = new Date();
  const uid = `booking-${Date.now()}@trueaxishq.com`;

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:" + (whiteLabel ? "-//Booking//EN" : "-//TrueAxis HQ//Booking//EN") + "",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${formatICSDate(now)}`,
    `DTSTART:${formatICSDate(start)}`,
    `DTEND:${formatICSDate(end)}`,
    `SUMMARY:${title}`,
    `DESCRIPTION:${description.replace(/\n/g, "\\n")}`,
    `ORGANIZER;CN=${organizerName}:mailto:${organizerEmail}`,
    `ATTENDEE;CN=${attendeeName};RSVP=TRUE:mailto:${attendeeEmail}`,
    "STATUS:TENTATIVE",
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    `DESCRIPTION:Reminder: ${title} in 1 hour`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function downloadICS(icsContent: string, filename: string) {
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function buildGoogleCalendarUrl({
  title, description, date, time, durationMins,
}: { title: string; description: string; date: string; time: string; durationMins: number }): string {
  const parseDateTime = (dateStr: string, timeStr: string): Date => {
    const isoMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoMatch) {
      const [, y, m, d] = isoMatch;
      const t = parseTime12(timeStr);
      return new Date(`${y}-${m}-${d}T${t}:00`);
    }
    const parsed = new Date(`${dateStr} ${timeStr}`);
    if (!isNaN(parsed.getTime())) return parsed;
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(9, 0, 0, 0); return tomorrow;
  };
  const parseTime12 = (t: string): string => {
    const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (!m) return "09:00";
    let h = parseInt(m[1], 10); const min = m[2]; const ampm = m[3].toUpperCase();
    if (ampm === "PM" && h !== 12) h += 12;
    if (ampm === "AM" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${min}`;
  };
  const formatGCal = (d: Date): string => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  };
  const start = parseDateTime(date, time);
  const end = new Date(start.getTime() + durationMins * 60 * 1000);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    details: description,
    dates: `${formatGCal(start)}/${formatGCal(end)}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// Services are loaded dynamically from the booking page owner's configuration

function getNextDays(count: number, weekdays: number[]) {
  const days: Date[] = [];
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 12));
  for (let i = 1; i <= 100 && days.length < count; i++) {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + i);
    if (weekdays.includes(day.getUTCDay())) days.push(day);
  }
  return days;
}

export default function BookingPage() {
  const params = useParams<{ username: string }>();
  const username = params.username ?? "";
  const [step, setStep] = useState<"details" | "datetime" | "confirm" | "success">("details");
  const [depositCheckoutUrl, setDepositCheckoutUrl] = useState<string | null>(null);
  const [estimatePhotos, setEstimatePhotos] = useState<{ file: File; previewUrl: string }[]>([]);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [form, setForm] = useState({
    clientName: "",
    clientEmail: "",
    clientPhone: "",
    smsOptIn: false,
    service: "",
    message: "",
    preferredDate: "",
    preferredTime: "",
  });
  const [detailsError, setDetailsError] = useState("");

  const pageQuery = trpc.booking.getPage.useQuery({ username }, { enabled: !!username });
  // Agency white-label: the business's own brand replaces ours on this page.
  const whiteLabel = pageQuery.data?.whiteLabel === true;
  useEffect(() => { document.title = username ? `Book with @${username}${whiteLabel ? "" : " — TrueAxis HQ"}` : "Book a Session — TrueAxis HQ"; }, [username, whiteLabel]);
  const submitMutation = trpc.booking.submit.useMutation({
    onSuccess: () => setStep("success"),
    onError: (e) => toast.error("Booking failed: " + e.message),
  });
  const beginPublicUpload = trpc.photos.beginPublicUpload.useMutation();

  const handleSubmit = async () => {
    let photoUploadToken: string | undefined;
    // Estimate photos are accepted only within a short-lived, booking-bound
    // session. The final booking attaches only the files that session registered.
    if (estimatePhotos.length > 0) {
      setPhotoUploading(true);
      try {
        const session = await beginPublicUpload.mutateAsync({ hostUsername: username, purpose: "booking" });
        photoUploadToken = session.uploadToken;
        for (const { file } of estimatePhotos) {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("photoType", "estimate");
          fd.append("uploadToken", photoUploadToken);
          const res = await fetch("/api/photos/upload", { method: "POST", body: fd });
          if (!res.ok) throw new Error("Photo upload failed");
        }
      } catch (err) {
        console.error("[EstimatePhoto]", err);
        toast.error("We could not securely upload your estimate photos. Please try again.");
        setPhotoUploading(false);
        return;
      }
      setPhotoUploading(false);
    }
    const result = await submitMutation.mutateAsync({
      hostUsername: username,
      clientName: form.clientName,
      clientEmail: form.clientEmail,
      clientPhone: form.clientPhone || undefined,
      smsOptIn: form.smsOptIn || undefined,
      service: form.service,
      message: form.message || undefined,
      preferredDate: form.preferredDate,
      preferredTime: form.preferredTime,
      photoUploadToken,
    });
    setDepositCheckoutUrl(result.depositCheckoutUrl ?? null);
  };

  // Returning from Stripe deposit checkout: the webhook is authoritative, so
  // keep the copy honest — payment submitted, confirmation follows.
  const search = useSearch();
  useEffect(() => {
    if (new URLSearchParams(search).get("deposit_returned") === "1") {
      toast.success("Deposit payment submitted. We'll confirm your booking deposit shortly.");
    }
  }, [search]);

  // Loading state
  if (pageQuery.isLoading) {
    return (
      <div className="min-h-screen bg-card flex items-center justify-center" role="status" aria-label="Loading booking page">
        <div className="text-center">
          <Loader2 className="w-10 h-10 text-amber-ink animate-spin mx-auto mb-3" aria-hidden="true" />
          <p className="text-gray-600 text-sm">Loading booking page…</p>
        </div>
      </div>
    );
  }

  // Not found
  if (!pageQuery.data) {
    return <PublicRecoveryState eyebrow="TrueAxis HQ booking" title="This booking page is unavailable" description={`The booking page for @${username || "this workspace"} does not exist or is no longer available.`} privacyNote="For privacy, unavailable booking links cannot be restored from this page." />;
  }

  const host = pageQuery.data;
  const publishedSchedule = host.bookingAvailability ?? DEFAULT_PUBLIC_BOOKING_SCHEDULE;
  // Occupancy must use the SAME interval-overlap rule the server enforces on
  // booking.submit (duration + buffer), not an exact time match — otherwise the
  // page would offer slots that submit then rejects with 409. Found by the live
  // click-everything sweep: a 90-minute booking at 09:00 left 10:00 shown as
  // available, and submitting it failed with an overlap conflict.
  const formServiceDurationMins = host.bookingServiceCatalog?.find(service => service.name === form.service)?.durationMinutes ?? 60;
  const bufferMins = publishedSchedule.bufferMinutes ?? 0;
  const slotOccupied = (isoDate: string, time: string) =>
    host.bookedSlots?.some((slot: { date: string; time: string; duration?: number | null }) =>
      slot.date === isoDate &&
      doPublicBookingIntervalsOverlap(time, formServiceDurationMins + bufferMins, slot.time, (slot.duration ?? 60) + bufferMins)) ?? false;
  const availableDays = getNextDays(14, publishedSchedule.weekdays);

  // Success / Confirmation screen
  if (step === "success") {
    const selectedDurationMins = host.bookingServiceCatalog?.find(service => service.name === form.service)?.durationMinutes ?? 60;
    const icsTitle = `${form.service} with ${host.name}`;
    const icsDescription = `Service: ${form.service}\nClient: ${form.clientName}\nEmail: ${form.clientEmail}${form.message ? `\nMessage: ${form.message}` : ""}${whiteLabel ? "" : "\\n\\nBooked via TrueAxis HQ"}`;
    const icsContent = generateICS({
      title: icsTitle,
      description: icsDescription,
      date: form.preferredDate,
      time: form.preferredTime,
      durationMins: selectedDurationMins,
      organizerName: host.name ?? "Your Host",
      organizerEmail: "noreply@trueaxishq.com",
      attendeeEmail: form.clientEmail,
      attendeeName: form.clientName,
      whiteLabel,
    });
    const googleUrl = buildGoogleCalendarUrl({
      title: icsTitle,
      description: icsDescription,
      date: form.preferredDate,
      time: form.preferredTime,
      durationMins: selectedDurationMins,
    });

    return (
      <div className="min-h-screen bg-card fade-in-up">
        {/* Header */}
        <header className="bg-[var(--background)] border-b border-[var(--border)] px-4 py-3.5">
          <div className="max-w-xl mx-auto flex items-center gap-3">
            <img
              src={TRUEAXIS_LOGO_URL}
              alt="TrueAxis HQ"
              className="h-7 w-auto object-contain flex-shrink-0"
            />
          </div>
        </header>

        <div className="max-w-lg mx-auto px-4 pt-10 pb-16 page-bottom">
          {/* Animated checkmark */}
          <div className="text-center mb-8" role="status">
            <div className="relative inline-flex items-center justify-center w-20 h-20 mx-auto mb-5">
              <div className="absolute inset-0 rounded-full bg-[#D4922A]/15 animate-ping opacity-40" />
              <div className="relative w-20 h-20 rounded-full bg-[#D4922A]/15 flex items-center justify-center">
                <CheckCircle className="w-10 h-10 text-amber-ink" />
              </div>
            </div>
            <h1 className="text-3xl font-extrabold text-[var(--foreground)] mb-2">
              You're Booked!
            </h1>
            <p className="text-[var(--foreground-soft)] text-sm max-w-sm mx-auto">
              Your appointment request has been recorded for <strong className="text-[var(--foreground)]">{host.name}</strong>. Keep the details below for your records.
            </p>
          </div>

          {/* Booking summary card */}
          <div className="bg-[var(--background)] border border-[var(--border)] rounded-xl p-5 mb-5">
            <div className="flex items-center gap-2 mb-4">
              <CalendarDays className="w-4 h-4 text-amber-ink" />
              <span className="text-xs font-bold text-amber-ink uppercase tracking-wider">Booking Summary</span>
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-[var(--foreground-soft)] flex items-center gap-2"><Briefcase className="w-3.5 h-3.5" />Service</span>
                <span className="text-sm font-semibold text-[var(--foreground)]">{form.service}</span>
              </div>
              <div className="h-px bg-[var(--background)]" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-[var(--foreground-soft)] flex items-center gap-2"><Calendar className="w-3.5 h-3.5" />Date</span>
                <span className="text-sm font-semibold text-[var(--foreground)]">{(() => { const d = new Date(form.preferredDate + 'T12:00:00'); return isNaN(d.getTime()) ? form.preferredDate : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); })()}</span>
              </div>
              <div className="h-px bg-[var(--background)]" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-[var(--foreground-soft)] flex items-center gap-2"><Clock className="w-3.5 h-3.5" />Time</span>
                <span className="text-sm font-semibold text-[var(--foreground)]">{form.preferredTime}</span>
              </div>
              <div className="h-px bg-[var(--background)]" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-[var(--foreground-soft)] flex items-center gap-2"><User className="w-3.5 h-3.5" />With</span>
                <span className="text-sm font-semibold text-[var(--foreground)]">{host.name}</span>
              </div>
            </div>
          </div>

          {/* Deposit collection */}
          {depositCheckoutUrl && (() => {
            const catalogEntry = host.bookingServiceCatalog?.find(entry => entry.name === form.service);
            const deposit = catalogEntry?.depositAmountCents;
            return (
              <div className="bg-[#1C2333] border border-[#2c3d56] rounded-xl p-5 mb-5">
                <div className="flex items-center gap-2 mb-2">
                  <CreditCard className="w-4 h-4 text-amber-ink" />
                  <span className="text-xs font-bold text-amber-ink uppercase tracking-wider">Secure Your Booking</span>
                </div>
                <p className="text-xs text-white/75 mb-4">
                  This service requires a {deposit ? `$${(deposit / 100).toFixed(deposit % 100 === 0 ? 0 : 2)}` : ""} booking deposit to hold your slot. Pay securely now with card.
                </p>
                <button
                  type="button"
                  onClick={() => { window.location.assign(depositCheckoutUrl); }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#D4922A] hover:bg-[#8A5E10] transition-colors text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                >
                  <CreditCard className="w-4 h-4" />
                  Pay booking deposit{deposit ? ` ($${(deposit / 100).toFixed(deposit % 100 === 0 ? 0 : 2)})` : ""}
                </button>
              </div>
            );
          })()}

          {/* Calendar add section */}
          <div className="bg-[var(--background)] border border-[var(--border)] rounded-xl p-5 mb-5">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-amber-ink" />
              <span className="text-xs font-bold text-amber-ink uppercase tracking-wider">Add to Your Calendar</span>
            </div>
            <p className="text-xs text-[var(--foreground-soft)] mb-4">Save this appointment so you never miss it. Includes a 1-hour reminder.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Download .ics */}
              <button
                onClick={() => {
                  downloadICS(icsContent, `booking-${form.preferredDate}.ics`);
                  toast.success("Calendar file downloaded!");
                }}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--background)] hover:bg-[var(--muted)] transition-colors text-sm font-semibold text-[var(--foreground)]"
              >
                <Download className="w-4 h-4 text-amber-ink" />
                Download .ics
              </button>

              {/* Google Calendar */}
              <a
                href={googleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--background)] hover:bg-[var(--muted)] transition-colors text-sm font-semibold text-[var(--foreground)]"
              >
                <ExternalLink className="w-4 h-4 text-[#4285F4]" />
                Google Calendar
              </a>

              {/* Apple Calendar (same .ics, just labelled differently) */}
              <button
                onClick={() => {
                  downloadICS(icsContent, `booking-${form.preferredDate}.ics`);
                  toast.success("Calendar file downloaded — open it to add to Apple Calendar!");
                }}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--background)] hover:bg-[var(--muted)] transition-colors text-sm font-semibold text-[var(--foreground)]"
              >
                <CalendarDays className="w-4 h-4 text-[#A2AAAD]" />
                Apple Calendar
              </button>
            </div>
          </div>

          {/* Recordkeeping note */}
          <div className="flex items-start gap-3 bg-[#D4922A]/8 border border-[#D4922A]/20 rounded-xl p-4 mb-6">
            <Mail className="w-4 h-4 text-amber-ink flex-shrink-0 mt-0.5" />
            <p className="text-xs text-[var(--foreground-soft)]">
              Add this appointment to your calendar or save these details for your records.
            </p>
          </div>

          {/* Book another */}
          <div className="text-center">
            <button
              onClick={() => {
                setStep("details");
                setForm({ clientName: "", clientEmail: "", clientPhone: "", smsOptIn: false, service: "", message: "", preferredDate: "", preferredTime: "" });
              }}
              className="text-sm text-[var(--foreground-soft)] hover:text-[var(--foreground)] underline underline-offset-2 transition-colors"
            >
              Book another appointment
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-card fade-in-up">
      <a href="#main-content" className="skip-link">Skip to main content</a>

      {/* Header */}
      <header className="bg-[var(--background)] border-b border-[var(--border)] px-4 py-3.5" role="banner">
        <div className="max-w-xl mx-auto flex items-center gap-3">
          {whiteLabel
            ? <span className="text-base font-semibold text-[var(--foreground)]">{host?.businessName || host?.name || `@${username}`}</span>
            : <>
                <img
                  src={TRUEAXIS_LOGO_URL}
                  alt="TrueAxis HQ"
                  className="h-7 w-auto object-contain flex-shrink-0"
                />
                <div className="w-px h-5 bg-[var(--border)] flex-shrink-0" aria-hidden="true" />
              </>}
          <div>
            <p className="text-xs text-[var(--muted-foreground)]">Booking with</p>
            <h1 className="text-sm font-bold text-[var(--foreground)]">
              {host.name}
            </h1>
          </div>
          <div className="ml-auto">
            <span className="text-xs bg-[#D4922A]/15 text-amber-ink border border-[#D4922A]/25 rounded-full px-3 py-1 font-semibold">
              Secure Booking
            </span>
          </div>
        </div>
      </header>

      {/* Progress */}
      <div className="bg-[var(--background)] border-b border-[var(--border)]" role="navigation" aria-label="Booking progress">
        <div className="max-w-xl mx-auto px-4 py-3">
          <div className="flex items-center gap-2" role="list">
            {[
              { id: "details", label: "Your Details" },
              { id: "datetime", label: "Date & Time" },
              { id: "confirm", label: "Confirm" },
            ].map((s, i) => {
              const steps = ["details", "datetime", "confirm"];
              const currentIdx = steps.indexOf(step);
              const stepIdx = steps.indexOf(s.id);
              const isDone = stepIdx < currentIdx;
              const isCurrent = stepIdx === currentIdx;
              return (
                <div key={s.id} role="listitem" className="flex items-center gap-2 flex-1">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                        isDone ? "bg-[#D4922A] text-[var(--foreground)]" :
                        isCurrent ? "bg-[#D4922A]/20 text-amber-ink border-2 border-[#D4922A]" :
                        "bg-[var(--muted)] text-gray-600"
                      }`}
                      aria-current={isCurrent ? "step" : undefined}
                    >
                      {isDone ? <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" /> : i + 1}
                    </div>
                    <span className={`block text-[11px] font-medium sm:text-xs ${
                      isCurrent ? "text-amber-ink" : isDone ? "text-[var(--muted-foreground)]" : "text-gray-600"
                    }`}>
                      {s.label}
                    </span>
                  </div>
                  {i < 2 && <div className="flex-1 h-px bg-[var(--muted)] mx-1" aria-hidden="true" />}
                </div>
              );
            })}
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            {step === "details" ? "Step 1 of 3: Your details." : step === "datetime" ? "Step 2 of 3: Choose a date and time." : "Step 3 of 3: Confirm your booking."}
          </p>
        </div>
      </div>

      {/* Main */}
      <main id="main-content" className="max-w-xl mx-auto px-4 pt-8 pb-10 page-bottom">

        {/* Step 1: Details */}
        {step === "details" && (
          <section aria-label="Your contact details">
            <h2 className="text-xl font-bold text-[var(--foreground)] mb-1">
              Tell us about yourself
            </h2>
            <p className="text-sm text-[var(--muted-foreground)] mb-6">We'll share this with {host.name} to prepare for your session.</p>

            <div className="space-y-4">
              <div>
                <label htmlFor="client-name" className="form-label">
                  Full Name <span aria-hidden="true" className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted-foreground)]" aria-hidden="true" />
                  <input
                    id="client-name"
                    type="text"
                    value={form.clientName}
                    onChange={e => setForm(p => ({ ...p, clientName: e.target.value }))}
                    placeholder="Jane Smith"
                    className="form-input-light pl-10"
                    required
                    aria-required="true"
                    autoComplete="name"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="client-email" className="form-label">
                  Email Address <span aria-hidden="true" className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted-foreground)]" aria-hidden="true" />
                  <input
                    id="client-email"
                    type="email"
                    value={form.clientEmail}
                    onChange={e => setForm(p => ({ ...p, clientEmail: e.target.value }))}
                    placeholder="jane@example.com"
                    className="form-input-light pl-10"
                    required
                    aria-required="true"
                    autoComplete="email"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="client-phone" className="form-label">
                  Phone Number <span className="text-[var(--muted-foreground)]">(optional)</span>
                </label>
                <div className="relative">
                  <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted-foreground)]" aria-hidden="true" />
                  <input
                    id="client-phone"
                    type="tel"
                    value={form.clientPhone}
                    onChange={e => setForm(p => ({ ...p, clientPhone: e.target.value }))}
                    placeholder="(512) 555-0100"
                    className="form-input-light pl-10"
                    autoComplete="tel"
                  />
                </div>
                {form.clientPhone.trim().length > 0 && (
                  <label htmlFor="sms-opt-in" className="mt-2 flex cursor-pointer items-start gap-2 text-sm text-[#333333]">
                    <input
                      id="sms-opt-in"
                      type="checkbox"
                      checked={form.smsOptIn}
                      onChange={e => setForm(p => ({ ...p, smsOptIn: e.target.checked }))}
                      className="mt-0.5 h-4 w-4 accent-[#D4922A]"
                    />
                    <span>Text me my booking confirmation and updates about this appointment. Message rates may apply; reply STOP to opt out.</span>
                  </label>
                )}
              </div>

              <div>
                <label htmlFor="service-select" className="form-label">
                  Service Needed <span aria-hidden="true" className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <Briefcase className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted-foreground)]" aria-hidden="true" />
                  <select
                    id="service-select"
                    value={form.service}
                    onChange={e => setForm(p => ({ ...p, service: e.target.value }))}
                    className="form-input-light pl-10 appearance-none"
                    required
                    aria-required="true"
                  >
                    <option value="">Select a service…</option>
                    {(host.bookingServices && host.bookingServices.length > 0
                      ? host.bookingServices
                      : DEFAULT_PUBLIC_BOOKING_SERVICES
                    ).map((s: string) => {
                      const catalogEntry = host.bookingServiceCatalog?.find(entry => entry.name === s);
                      const deposit = catalogEntry?.depositAmountCents;
                      return <option key={s} value={s}>{deposit ? `${s} — $${(deposit / 100).toFixed(deposit % 100 === 0 ? 0 : 2)} deposit` : s}</option>;
                    })}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="client-message" className="form-label">
                  Message <span className="text-[var(--muted-foreground)] font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <MessageSquare className="absolute left-3.5 top-3 w-4 h-4 text-[var(--muted-foreground)]" aria-hidden="true" />
                  <textarea
                    id="client-message"
                    value={form.message}
                    onChange={e => setForm(p => ({ ...p, message: e.target.value }))}
                    placeholder="Briefly describe what you'd like to work on…"
                    rows={3}
                    className="form-input-light pl-10 resize-none"
                    maxLength={500}
                  />
                </div>
                <p className="form-hint">{form.message.length}/500</p>
              </div>
            </div>

            {detailsError && (
              <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">{detailsError}</p>
            )}
            <Button
              className="w-full gradient-amber text-[var(--foreground)] border-0 mt-6 h-12 text-base"
              onClick={() => {
                if (!form.clientName.trim()) { setDetailsError("Please enter your name."); return; }
                if (!form.clientEmail.includes("@")) { setDetailsError("Please enter a valid email address."); return; }
                if (!form.service) { setDetailsError("Please select a service."); return; }
                setDetailsError("");
                setStep("datetime");
              }}
              aria-label="Continue to date and time selection"
            >
              Continue
            </Button>
          </section>
        )}

        {/* Step 2: Date & Time */}
        {step === "datetime" && (
          <section aria-label="Select date and time">
            <button
              onClick={() => setStep("details")}
              className="flex items-center gap-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] mb-5 min-h-[44px] transition-colors"
              aria-label="Back to your details"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back
            </button>

            <h2 className="text-xl font-bold text-[var(--foreground)] mb-1">
              Choose a date & time
            </h2>
            <p className="text-sm text-gray-600 mb-6">Choose from the provider’s published appointment times.</p>

            {/* Date picker */}
            <fieldset className="mb-6">
              <legend className="form-label mb-3">Select a date</legend>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" role="group" aria-label="Available dates">
                {availableDays.map(day => {
                  const isoDate = day.toISOString().slice(0, 10);
                  const dateStr = day.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
                  const dayName = day.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
                  const dayNum = day.getUTCDate();
                  const isSelected = form.preferredDate === isoDate;
                  const isFullyOccupied = publishedSchedule.timeSlots.every(time => slotOccupied(isoDate, time));
                  return (
                    <button
                      key={isoDate}
                      onClick={() => setForm(p => ({ ...p, preferredDate: isoDate, preferredTime: "" }))}
                      disabled={isFullyOccupied}
                      aria-pressed={isSelected}
                      aria-label={isFullyOccupied ? `${dayName} ${dateStr} is fully booked` : `${dayName} ${dateStr}`}
                      className={`p-3 rounded-xl border-2 text-center transition-all min-h-[64px] focus-visible:outline-[3px] focus-visible:outline-[#D4922A] focus-visible:outline-offset-2 ${
                        isFullyOccupied
                          ? "cursor-not-allowed border-[var(--border)] bg-[var(--muted)] text-[#9A9892] opacity-70"
                          : isSelected
                          ? "border-[#D4922A] bg-[#D4922A]/10 text-amber-ink"
                          : "border-[var(--border-strong)] bg-[var(--background)] hover:border-white/25 text-[var(--foreground-soft)]"
                      }`}
                    >
                      <p className="text-xs text-[var(--muted-foreground)]">{dayName}</p>
                      <p className="text-lg font-bold">{dayNum}</p>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Time picker */}
            {form.preferredDate && (
              <fieldset className="mb-6">
                <legend className="form-label mb-3">Select a time</legend>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" role="group" aria-label="Available time slots">
                  {publishedSchedule.timeSlots.map(time => {
                    const isSelected = form.preferredTime === time;
                    const isOccupied = slotOccupied(form.preferredDate, time);
                    return (
                      <button
                        key={time}
                        onClick={() => setForm(p => ({ ...p, preferredTime: time }))}
                        disabled={isOccupied}
                        aria-pressed={isSelected}
                        aria-label={isOccupied ? `${time} is unavailable` : time}
                        className={`py-2.5 px-3 rounded-xl border-2 text-sm font-medium transition-all min-h-[44px] focus-visible:outline-[3px] focus-visible:outline-[#D4922A] focus-visible:outline-offset-2 ${
                          isOccupied
                            ? "cursor-not-allowed border-[var(--border)] bg-[var(--muted)] text-[#9A9892] line-through"
                            : isSelected
                            ? "border-[#D4922A] bg-[#D4922A]/10 text-amber-ink"
                            : "border-[var(--border-strong)] bg-[var(--background)] hover:border-white/25 text-[var(--foreground-soft)]"
                        }`}
                      >
                        {time}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <Button
              className="w-full gradient-amber text-[var(--foreground)] border-0 h-12 text-base"
              onClick={() => {
                if (!form.preferredDate) { toast.error("Please select a date"); return; }
                if (!form.preferredTime) { toast.error("Please select a time"); return; }
                setStep("confirm");
              }}
              disabled={!form.preferredDate || !form.preferredTime}
              aria-label="Continue to confirmation"
            >
              Continue
            </Button>
          </section>
        )}

        {/* Step 3: Confirm */}
        {step === "confirm" && (
          <section aria-label="Confirm your booking">
            <button
              onClick={() => setStep("datetime")}
              className="flex items-center gap-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] mb-5 min-h-[44px] transition-colors"
              aria-label="Back to date and time selection"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back
            </button>

            <h2 className="text-xl font-bold text-[var(--foreground)] mb-1">
              Confirm your booking
            </h2>
            <p className="text-sm text-[var(--muted-foreground)] mb-4">Please review the details below before submitting.</p>

            {/* Estimate photo upload */}
            <div className="mb-5 p-4 bg-[var(--background)] rounded-xl border border-[var(--border)]">
              <p className="text-sm font-semibold text-[var(--foreground)] mb-1 flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-amber-ink" />
                Estimate Photos
                <span className="text-xs font-normal text-[var(--muted-foreground)]">(optional)</span>
              </p>
              <p className="text-xs text-[var(--muted-foreground)] mb-3">Upload photos of the work area so {host.name} can prepare an accurate estimate.</p>
              {estimatePhotos.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-3">
                  {estimatePhotos.map((ep, idx) => (
                    <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-[var(--border)]">
                      <img src={ep.previewUrl} alt={`Estimate photo ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setEstimatePhotos(prev => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 flex items-center justify-center text-white hover:bg-black"
                        aria-label={`Remove photo ${idx + 1}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <label className="flex items-center gap-2 cursor-pointer border border-dashed border-[var(--border-strong)] rounded-xl px-4 py-2.5 hover:border-[#D4922A]/60 hover:bg-[#D4922A]/5 transition-all focus-within:ring-2 focus-within:ring-[#D4922A] focus-within:ring-offset-2">
                <Upload className="w-4 h-4 text-[var(--muted-foreground)]" />
                <span className="text-sm text-[var(--muted-foreground)]">
                  {estimatePhotos.length > 0 ? `${estimatePhotos.length} photo${estimatePhotos.length > 1 ? "s" : ""} added — add more` : "Click to add photos"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const allFiles = Array.from(e.target.files || []);
                    const files = allFiles.filter(f => f.size <= 16 * 1024 * 1024);
                    if (files.length < allFiles.length) toast.error("Photos larger than 16 MB were skipped.");
                    const newPhotos = files.map(f => ({ file: f, previewUrl: URL.createObjectURL(f) }));
                    setEstimatePhotos(prev => [...prev, ...newPhotos]);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            <div className="bg-[var(--background)] rounded-xl border border-[var(--border)] p-5 space-y-4 mb-6">
              <div className="flex items-center gap-3 pb-4 border-b border-[var(--border)]">
                <div className="w-10 h-10 rounded-xl bg-[#D4922A]/15 border border-[#D4922A]/25 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                  <User className="w-5 h-5 text-amber-ink" />
                </div>
                <div>
                  <p className="font-bold text-[var(--foreground)]">{host.name}</p>
                  <p className="text-xs text-[var(--muted-foreground)]">Your service provider</p>
                </div>
              </div>

              {[
                { icon: User, label: "Your Name", value: form.clientName },
                { icon: Mail, label: "Email", value: form.clientEmail },
                { icon: Briefcase, label: "Service", value: form.service },
                { icon: Calendar, label: "Date", value: (() => { const d = new Date(form.preferredDate + 'T12:00:00'); return isNaN(d.getTime()) ? form.preferredDate : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); })() },
                { icon: Clock, label: "Time", value: form.preferredTime },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[var(--background)] border border-[var(--border)] flex items-center justify-center flex-shrink-0" aria-hidden="true">
                    <Icon className="w-4 h-4 text-[var(--muted-foreground)]" />
                  </div>
                  <div>
                    <p className="text-xs text-[var(--muted-foreground)]">{label}</p>
                    <p className="text-sm font-semibold text-[var(--foreground)]">{value}</p>
                  </div>
                </div>
              ))}

              {form.message && (
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[var(--background)] border border-[var(--border)] flex items-center justify-center flex-shrink-0 mt-0.5" aria-hidden="true">
                    <MessageSquare className="w-4 h-4 text-[var(--muted-foreground)]" />
                  </div>
                  <div>
                    <p className="text-xs text-[var(--muted-foreground)]">Message</p>
                    <p className="text-sm text-[var(--foreground-soft)]">{form.message}</p>
                  </div>
                </div>
              )}
            </div>

            <Button
              className="w-full gradient-amber text-[var(--foreground)] border-0 h-12 text-base gap-2"
              onClick={() => void handleSubmit()}
              disabled={submitMutation.isPending || photoUploading}
              aria-busy={submitMutation.isPending || photoUploading}
              aria-label="Submit booking request"
            >
              {submitMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Sending Request…
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" aria-hidden="true" />
                  Confirm Booking
                </>
              )}
            </Button>

            <p className="text-xs text-gray-600 text-center mt-3">
              By booking, you agree that {host.name} will contact you to confirm the appointment.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
