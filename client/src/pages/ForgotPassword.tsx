import { TRUEAXIS_LOGO_URL } from "@shared/const";
import { useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Loader2, Mail, CheckCircle2, ArrowLeft } from "lucide-react";



export default function ForgotPassword() {
  const [, navigate] = useLocation();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  const forgotMutation = trpc.auth.forgotPassword.useMutation({
    onSuccess: () => {
      setSent(true);
    },
    onError: (err) => {
      toast.error(err.message || "Something went wrong. Please try again.");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    forgotMutation.mutate({ email: email.trim(), origin: window.location.origin });
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12" style={{ background: "var(--background)" }}>
      {/* Logo */}
      <button
        onClick={() => navigate("/")}
        className="mb-8 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] rounded-lg"
        aria-label="Go to homepage"
        style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
      >
        <img src={TRUEAXIS_LOGO_URL} alt="TrueAxis HQ" className="h-12 w-auto object-contain" />
      </button>

      {/* Card */}
      <div
        className="w-full max-w-md rounded-xl p-8 sm:p-10"
        style={{ background: "var(--background)", border: "1px solid rgba(212,146,42,0.15)" }}
      >
        {sent ? (
          /* Success state */
          <div className="text-center">
            <div
              className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-6"
              style={{ background: "rgba(212,146,42,0.10)", border: "1px solid rgba(212,146,42,0.20)" }}
            >
              <CheckCircle2 size={32} style={{ color: "var(--color-amber-ink)" }} />
            </div>
            <h1
              className="mb-3"
              style={{ fontWeight: 700, fontSize: "1.5rem", color: "var(--foreground)" }}
            >
              Check your email
            </h1>
            <p className="mb-8 leading-relaxed" style={{ fontSize: "0.9rem", color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>
              If an account exists for{" "}
              <strong style={{ color: "var(--color-amber-ink)" }}>{email}</strong>, a password reset link has been
              sent to that address. Check your inbox and spam folder. The link expires in 1 hour.
              If no email arrives, email delivery may not be set up yet — ask the workspace owner to reset your password.
            </p>
            <button
              onClick={() => navigate("/login")}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-sm"
              style={{
                background: "linear-gradient(135deg, #D4922A, #e1c07e)",
                color: "#0D1117",
                fontSize: "0.9375rem",
                border: "none",
                cursor: "pointer",
              }}
            >
              Back to Sign In
            </button>
          </div>
        ) : (
          /* Request form */
          <>
            <div
              className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-6"
              style={{ background: "rgba(212,146,42,0.10)", border: "1px solid rgba(212,146,42,0.20)" }}
            >
              <Mail size={24} style={{ color: "var(--color-amber-ink)" }} />
            </div>
            <h1
              className="text-center mb-2"
              style={{ fontWeight: 700, fontSize: "1.625rem", color: "var(--foreground)" }}
            >
              Reset your password
            </h1>
            <p className="text-center mb-8" style={{ fontSize: "0.9rem", color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>
              Enter your email and we'll send you a reset link
            </p>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-semibold mb-1.5"
                  style={{ color: "color-mix(in oklab, var(--foreground) 70%, transparent)" }}
                >
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  maxLength={320}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  autoFocus
                  autoComplete="email"
                  className="form-input"
                />
              </div>

              <button
                type="submit"
                aria-label={forgotMutation.isPending ? "Sending reset link" : "Send reset link"}
                disabled={forgotMutation.isPending || !email.trim()}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-sm transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: "linear-gradient(135deg, #D4922A, #e1c07e)",
                  color: "#0D1117",
                  fontSize: "0.9375rem",
                  border: "none",
                  cursor: forgotMutation.isPending ? "not-allowed" : "pointer",
                }}
              >
                {forgotMutation.isPending ? (
                  <><Loader2 size={16} className="animate-spin" /> Sending…</>
                ) : (
                  "Send Reset Link"
                )}
              </button>
            </form>

            <p className="text-center mt-6 text-sm" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>
              Remember your password?{" "}
              <button
                onClick={() => navigate("/login")}
                className="font-semibold transition-colors hover:opacity-80"
                style={{ color: "var(--color-amber-ink)", background: "none", border: "none", cursor: "pointer", padding: 0, minHeight: "auto", minWidth: "auto" }}
              >
                Sign in
              </button>
            </p>
          </>
        )}
      </div>

      {/* Back link */}
      <button
        onClick={() => navigate("/")}
        className="mt-6 flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors hover:bg-[var(--foreground)]/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
        style={{ color: "color-mix(in oklab, var(--foreground) 72%, transparent)", background: "none", border: "none", cursor: "pointer" }}
      >
        <ArrowLeft size={14} />
        Back to homepage
      </button>
    </div>
  );
}
