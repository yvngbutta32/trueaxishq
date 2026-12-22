import { useState } from "react";
import { useParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Star, CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { PublicRecoveryState } from "@/components/PublicRecoveryState";

export default function TestimonialSubmit() {
  const { token } = useParams<{ token: string }>();
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [body, setBody] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const { data, isLoading, error } = trpc.testimonials.getByToken.useQuery(
    { token: token ?? "" },
    { enabled: !!token, retry: false }
  );

  const submitMutation = trpc.testimonials.submit.useMutation({
    onSuccess: () => setSubmitted(true),
    onError: (err) => toast.error(err.message),
  });

  if (!token) return null;

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--muted)] flex items-center justify-center" role="status">
        <div className="text-center"><Loader2 className="mx-auto w-8 h-8 text-amber-ink animate-spin" aria-hidden="true" /><p className="mt-3 text-sm text-gray-600">Loading your feedback form…</p></div>
      </div>
    );
  }

  if (error || !data) {
    return <PublicRecoveryState eyebrow="TrueAxis HQ feedback" title="This feedback link is unavailable" description="It may be expired, already submitted, or copied incorrectly. Contact the sender if you need a fresh secure link." privacyNote="For privacy, unavailable feedback links cannot be restored from this page." />;
  }

  if (data.status !== "requested" || submitted) {
    return (
      <div className="min-h-[100dvh] bg-[var(--muted)] flex items-center justify-center p-4">
        <div role="status" className="bg-white rounded-lg shadow-lg p-8 max-w-md w-full text-center">
          <CheckCircle2 className="w-14 h-14 text-green-500 mx-auto mb-4" aria-hidden="true" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Thank You!</h1>
          <p className="text-gray-600">Your testimonial has been submitted and is pending review.</p>
          <p className="text-sm text-gray-400 mt-4">You may close this window.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--muted)] flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-lg overflow-hidden max-w-lg w-full">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#D4922A] to-[#D4911A] p-6 text-white">
          <h1 className="text-xl font-bold">How was your experience?</h1>
          <p className="text-white/80 text-sm mt-1">
            Hi {data.clientName} — {data.freelancerName} would love your feedback.
          </p>
        </div>

        <div className="p-6 space-y-6">
          {/* Star Rating */}
          <div>
            <p id="testimonial-rating-label" className="text-sm font-semibold text-gray-700 mb-3">Your Rating *</p>
            <div className="flex gap-1 sm:gap-2" role="radiogroup" aria-labelledby="testimonial-rating-label">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  role="radio"
                  aria-checked={rating === star}
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHovered(star)}
                  onMouseLeave={() => setHovered(0)}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                  aria-label={`Rate ${star} star${star !== 1 ? "s" : ""}`}
                >
                  <Star
                    className={`w-9 h-9 transition-colors ${
                      star <= (hovered || rating)
                        ? "fill-[#D4922A] text-amber-ink"
                        : "text-gray-300"
                    }`}
                  />
                </button>
              ))}
            </div>
            {rating > 0 && (
              <p className="text-xs text-gray-500 mt-1">
                {["", "Poor", "Fair", "Good", "Great", "Excellent!"][rating]}
              </p>
            )}
          </div>

          {/* Written Review */}
          <div>
            <label htmlFor="testimonial-body" className="block text-sm font-semibold text-gray-700 mb-2">
              Your Testimonial *
            </label>
            <Textarea
              id="testimonial-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Share your experience working together..."
              rows={5}
              className="resize-none"
              maxLength={2000}
              aria-describedby="testimonial-body-help"
            />
            <p id="testimonial-body-help" className="text-xs text-gray-600 mt-1 flex justify-between gap-2"><span>Write at least 10 characters.</span><span>{body.length}/2000</span></p>
          </div>

          <div>
            <Button
              onClick={() => submitMutation.mutate({ token, body, rating })}
              disabled={rating === 0 || body.trim().length < 10 || submitMutation.isPending}
              aria-busy={submitMutation.isPending}
              className="w-full bg-[#D4922A] hover:bg-[#D4911A] text-[#221205] font-semibold py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
            >
              {submitMutation.isPending ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />Submitting…</>
              ) : (
                "Submit Testimonial"
              )}
            </Button>
            {(rating === 0 || body.trim().length < 10) && (
              <p className="mt-2 text-center text-xs text-gray-600">Add a star rating and write at least 10 characters to submit.</p>
            )}
          </div>

          <p className="text-xs text-gray-400 text-center">
            Your testimonial may be featured on the public booking page after review.
          </p>
        </div>
      </div>
    </div>
  );
}
