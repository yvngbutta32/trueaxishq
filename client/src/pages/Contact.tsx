import { TRUEAXIS_LOGO_URL } from "@shared/const";
import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, Mail, CheckCircle, Send, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

const MESSAGE_MAX = 5000;

export default function Contact() {
  const [, navigate] = useLocation();
  const contactParams = new URLSearchParams(window.location.search);
  const [form, setForm] = useState(() => ({
    name: "",
    email: "",
    subject: contactParams.get("subject") ?? "",
    message: contactParams.get("message") ?? "",
  }));
  const [submitted, setSubmitted] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.title = "Contact — TrueAxis HQ"; }, []);
  useEffect(() => {
    if (submitted) successHeadingRef.current?.focus();
  }, [submitted]);

  const submitContact = trpc.contact.submit.useMutation();

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = "Name is required";
    if (!form.email.trim()) e.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = "Enter a valid email";
    if (!form.subject.trim()) e.subject = "Subject is required";
    if (!form.message.trim()) e.message = "Message is required";
    else if (form.message.trim().length < 20) e.message = "Please provide more detail (at least 20 characters)";
    return e;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      const firstInvalid = ["name", "email", "subject", "message"].find(key => errs[key]);
      if (firstInvalid) document.getElementById(firstInvalid)?.focus();
      return;
    }
    try {
      await submitContact.mutateAsync({
        name: form.name.trim(),
        email: form.email.trim(),
        subject: form.subject.trim(),
        message: form.message.trim(),
      });
      setSubmitted(true);
      toast.success("Message received and saved in TrueAxis HQ.");
    } catch {
      setSubmitError("Your message could not be saved. Check your connection and try again.");
      toast.error("Something went wrong. Please try again later.");
    }
  };

  const field = (id: keyof typeof form, label: string, type = "text", multiline = false) => (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-[var(--foreground-soft)] mb-1.5">{label} <span aria-hidden="true">*</span></label>
      {multiline ? (
        <>
          <textarea
            maxLength={MESSAGE_MAX}
            required
            id={id}
            value={form[id]}
            onChange={e => { setForm(p => ({ ...p, [id]: e.target.value })); setErrors(p => ({ ...p, [id]: "" })); setSubmitError(""); }}
            rows={5}
            className={`w-full px-4 py-3 bg-white border rounded-xl text-[var(--foreground)] placeholder-[#9B9B9B] text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] transition-colors resize-none ${errors[id] ? "border-red-500" : "border-[var(--border)]"}`}
            placeholder={`Your ${label.toLowerCase()}...`}
            aria-invalid={!!errors[id]}
            aria-describedby={errors[id] ? `${id}-error` : `${id}-count`}
            aria-required="true"
            enterKeyHint="done"
          />
          <p id={`${id}-count`} className="text-[11px] text-[var(--muted-foreground)] mt-1 text-right">{form.message.length} / {MESSAGE_MAX}</p>
        </>
      ) : (
        <input
          id={id}
          type={type}
          required
          maxLength={id === "name" ? 255 : id === "subject" ? 500 : undefined}
          value={form[id]}
          onChange={e => { setForm(p => ({ ...p, [id]: e.target.value })); setErrors(p => ({ ...p, [id]: "" })); setSubmitError(""); }}
          className={`w-full px-4 py-3 bg-white border rounded-xl text-[var(--foreground)] placeholder-[#9B9B9B] text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] transition-colors ${errors[id] ? "border-red-500" : "border-[var(--border)]"}`}
          placeholder={`Your ${label.toLowerCase()}`}
          autoComplete={id === "email" ? "email" : id === "name" ? "name" : id === "subject" ? "off" : undefined}
          aria-invalid={!!errors[id]}
          aria-describedby={errors[id] ? `${id}-error` : undefined}
          aria-required="true"
          enterKeyHint="next"
          disabled={submitContact.isPending}
        />
      )}
      {errors[id] && <p id={`${id}-error`} role="alert" className="text-xs text-red-600 mt-1">{errors[id]}</p>}
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--muted)] text-[var(--foreground)]">
      <nav className="border-b border-[var(--border)] px-4 sm:px-6 py-4 flex items-center justify-between" aria-label="Contact page navigation">
        <button type="button" onClick={() => navigate("/")} className="flex items-center gap-2 text-amber-ink hover:opacity-80 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] rounded px-2 py-1 min-h-11">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span className="text-sm font-medium">Back to Home</span>
        </button>
        <img
          src={TRUEAXIS_LOGO_URL}
          alt="TrueAxis HQ"
          className="h-8 w-auto object-contain"
        />
      </nav>

      <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14">
        <div className="grid md:grid-cols-2 gap-12 items-start">
          {/* Left */}
          <div>
            <div className="inline-flex items-center gap-2 bg-[#D4922A]/15 text-amber-ink border border-[#D4922A]/30 rounded-full px-4 py-1.5 text-xs font-semibold mb-6">
              <Mail className="w-3 h-3" aria-hidden="true" />
              Get in Touch
            </div>
            <h1 className="text-4xl sm:text-5xl font-extrabold mb-4 leading-tight">
              We'd love to<br /><span className="text-amber-ink">hear from you.</span>
            </h1>
            <p className="text-[var(--foreground-soft)] leading-relaxed mb-6">
              Have a question about TrueAxis HQ? Use the form and send us the details. Your message is saved securely in the app for review.
            </p>
            <div className="flex items-start gap-4 bg-white border border-[var(--border)] rounded-xl p-4">
              <div className="w-9 h-9 rounded-xl bg-[#D4922A]/15 flex items-center justify-center flex-shrink-0">
                <Mail className="w-4 h-4 text-amber-ink" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--foreground)]">Send one message</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">No separate email setup is required.</p>
              </div>
            </div>
          </div>

          {/* Right — Form */}
          <div className="bg-white border border-[var(--border)] rounded-xl p-6 sm:p-8">
            {submitted ? (
              <div className="text-center py-8" role="status">
                <div className="w-16 h-16 rounded-full bg-[#D4922A]/15 flex items-center justify-center mx-auto mb-4">
                  <CheckCircle className="w-8 h-8 text-amber-ink" aria-hidden="true" />
                </div>
                <h2 ref={successHeadingRef} tabIndex={-1} className="text-xl font-bold mb-2 outline-none">Message Received!</h2>
                <p className="text-[var(--foreground-soft)] text-sm mb-6">Thank you for reaching out. Your message was received and saved in TrueAxis HQ for review.</p>
                <Button onClick={() => navigate("/")} className="bg-[#D4922A] hover:bg-[#D4911A] text-[#221205] border-0 px-6 py-2.5 rounded-xl text-sm min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
                  Back to Home
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate aria-busy={submitContact.isPending}>
                <h2 className="text-lg font-bold mb-1">Send us a message</h2>
                {submitError && (
                  <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
                    <p>{submitError}</p>
                  </div>
                )}
                <div className="grid sm:grid-cols-2 gap-4">
                  {field("name", "Full Name")}
                  {field("email", "Email Address", "email")}
                </div>
                {field("subject", "Subject")}
                {field("message", "Message", "text", true)}
                <Button
                  type="submit"
                  disabled={submitContact.isPending}
                  className="w-full bg-[#D4922A] hover:bg-[#D4911A] text-[#221205] border-0 py-3 rounded-xl text-sm font-semibold min-h-[48px] flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {submitContact.isPending ? (
                    <span className="flex items-center gap-2"><span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" aria-hidden="true" />Sending...</span>
                  ) : (
                    <span className="flex items-center gap-2"><Send className="w-4 h-4" aria-hidden="true" />Send Message</span>
                  )}
                </Button>
                <p className="text-[11px] text-[var(--muted-foreground)] text-center">Fields marked <span aria-hidden="true">*</span> are required. Your message is saved for review in TrueAxis HQ.</p>
              </form>
            )}
          </div>
        </div>
      </div>

      <footer className="border-t border-[var(--border)] py-8 px-4 text-center text-xs text-gray-600">
        <p>© {new Date().getFullYear()} TrueAxis HQ. All rights reserved.</p>
      </footer>
    </div>
  );
}
