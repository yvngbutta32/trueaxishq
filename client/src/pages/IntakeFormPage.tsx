/**
 * IntakeFormPage — Public form submission page
 * Route: /intake/:slug
 * Accessible without authentication.
 */
import { useState, useRef } from "react";
import { useParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { CheckCircle, ClipboardList, Camera, X, Upload, CalendarDays, ImageIcon } from "lucide-react";
import { PublicRecoveryState } from "@/components/PublicRecoveryState";

interface UploadedPhoto {
  key: string;
  url: string;
  previewUrl: string;
  name: string;
}

type FieldType = "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "date" | "number";

interface FormField {
  id: string;
  type: FieldType;
  label: string;
  placeholder?: string;
  required: boolean;
  options?: string[];
}

export default function IntakeFormPage() {
  const { slug } = useParams<{ slug: string }>();
  const [submitted, setSubmitted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [respondentName, setRespondentName] = useState("");
  const [respondentEmail, setRespondentEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Estimate photo upload state
  const [estimatePhotos, setEstimatePhotos] = useState<UploadedPhoto[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoUploadToken, setPhotoUploadToken] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const beginPublicUpload = trpc.photos.beginPublicUpload.useMutation();

  async function handlePhotoFile(file: File) {
    if (estimatePhotos.length >= 5) { toast.error("Maximum 5 estimate photos allowed."); return; }
    if (file.size > 16 * 1024 * 1024) { toast.error("Photo must be under 16 MB."); return; }
    if (!formData?.hostBookingUsername) { toast.error("Photo uploads are not available for this form."); return; }
    setUploadingPhoto(true);
    try {
      let uploadToken = photoUploadToken;
      if (!uploadToken) {
        const session = await beginPublicUpload.mutateAsync({ hostUsername: formData.hostBookingUsername, purpose: "intake" });
        uploadToken = session.uploadToken;
        setPhotoUploadToken(uploadToken);
      }
      const formPayload = new FormData();
      formPayload.append("file", file);
      formPayload.append("photoType", "estimate");
      formPayload.append("uploadToken", uploadToken);
      const uploadRes = await fetch("/api/photos/upload", { method: "POST", body: formPayload });
      if (!uploadRes.ok) throw new Error("Upload failed");
      const { photoKey, photoUrl } = await uploadRes.json() as { photoKey: string; photoUrl: string };
      setEstimatePhotos(prev => [...prev, { key: photoKey, url: photoUrl, previewUrl: URL.createObjectURL(file), name: file.name }]);
      toast.success("Photo added!");
    } catch { toast.error("Photo upload failed. Please try again."); }
    finally { setUploadingPhoto(false); }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handlePhotoFile(file);
    e.target.value = "";
  }

  const { data: formData, isLoading, isError } = trpc.intake.getPublicForm.useQuery(
    { slug: slug ?? "" },
    { enabled: !!slug, retry: false }
  );

  const submitMutation = trpc.intake.submitResponse.useMutation({
    onSuccess: () => setSubmitted(true),
    onError: (e) => setFieldErrors({ _form: e.message }),
  });

  let parsedFields: FormField[] = [];
  if (formData) {
    try { parsedFields = JSON.parse(formData.fields ?? "[]"); } catch {}
  }

  function validate() {
    const errs: Record<string, string> = {};
    if (!respondentName.trim()) errs["_name"] = "Your name is required.";
    for (const field of parsedFields) {
      if (field.required && !answers[field.id]?.trim()) {
        errs[field.id] = `${field.label} is required.`;
      }
      if (field.type === "email" && answers[field.id] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers[field.id])) {
        errs[field.id] = "Please enter a valid email address.";
      }
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    submitMutation.mutate({
      slug: slug ?? "",
      respondentName: respondentName.trim(),
      respondentEmail: respondentEmail.trim() || undefined,
      answers: {
        ...answers,
      },
      photoUploadToken: photoUploadToken ?? undefined,
    });
  }

  if (submitted) {
    const bookingUrl = formData?.hostBookingUsername
      ? `${window.location.origin}/book/${formData.hostBookingUsername}`
      : null;
    return (
      <div className="min-h-[100dvh] bg-[var(--muted)] flex items-center justify-center p-4">
        <div role="status" className="max-w-md w-full text-center">
          <div className="w-16 h-16 rounded-full bg-emerald-500/15 flex items-center justify-center mx-auto mb-4">
            <CheckCircle className="w-8 h-8 text-emerald-400" />
          </div>
          <h1 className="text-2xl font-bold text-[var(--foreground)] mb-2">Thank you!</h1>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] mb-6">
            Your response has been recorded. Keep this page open if you would like to continue to the next available step.
          </p>
          {bookingUrl && (
            <div className="bg-white border border-[var(--border)] rounded-lg p-5 text-left">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-xl bg-[#D4922A]/15 flex items-center justify-center flex-shrink-0">
                  <CalendarDays className="w-4.5 h-4.5 text-amber-ink" />
                </div>
                <div>
                  <p className="font-semibold text-sm text-[var(--foreground)]">Ready to book a session?</p>
                  <p className="text-xs text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">
                    {formData?.hostName ? `Schedule time with ${formData.hostName}` : "Choose a time that works for you"}
                  </p>
                </div>
              </div>
              <a
                href={bookingUrl}
                className="block w-full text-center py-2.5 px-4 rounded-xl bg-[#D4922A] text-[#221205] text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                Book a Session →
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--muted)] flex items-center justify-center p-4">
        <div className="max-w-lg w-full space-y-4">
          <Skeleton className="h-8 w-48 mx-auto" />
          <Skeleton className="h-4 w-64 mx-auto" />
          {[0, 1, 2].map(i => <Skeleton key={i} className="h-14 rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (isError || !formData) {
    return <PublicRecoveryState eyebrow="TrueAxis HQ intake" title="This form is unavailable" description="It may be inactive, expired, or copied incorrectly. Ask the sender for a current secure link if you still need to respond." privacyNote="For privacy, unavailable intake links cannot be restored from this page." />;
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--muted)] flex items-center justify-center p-4">
      <div className="max-w-lg w-full">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-lg bg-[#D4922A]/15 flex items-center justify-center mx-auto mb-4">
            <ClipboardList className="w-6 h-6 text-amber-ink" />
          </div>
          <h1 className="text-2xl font-bold text-[var(--foreground)]">{formData.name}</h1>
          {formData.description && (
            <p className="text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] mt-2">{formData.description}</p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="bg-white rounded-lg border border-[var(--border)] p-6 space-y-5">
          {fieldErrors._form && (
            <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-sm text-red-400">{fieldErrors._form}</div>
          )}

          {/* Respondent info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="intake-respondent-name" className="block text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5">Your Name *</label>
              <input
                id="intake-respondent-name"
                value={respondentName}
                onChange={e => setRespondentName(e.target.value)}
                placeholder="Full name"
                autoComplete="name"
                aria-required="true"
                aria-invalid={Boolean(fieldErrors._name)}
                aria-describedby={fieldErrors._name ? "intake-respondent-name-error" : undefined}
                className="form-input-light w-full"
              />
              {fieldErrors._name && <p id="intake-respondent-name-error" role="alert" className="text-[11px] text-red-700 mt-1">{fieldErrors._name}</p>}
            </div>
            <div>
              <label htmlFor="intake-respondent-email" className="block text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5">Email (optional)</label>
              <input
                id="intake-respondent-email"
                type="email"
                value={respondentEmail}
                onChange={e => setRespondentEmail(e.target.value)}
                placeholder="your@email.com"
                autoComplete="email"
                className="form-input-light w-full"
              />
            </div>
          </div>

          {/* Dynamic fields */}
          {parsedFields.map(field => {
            const inputId = `intake-field-${field.id}`;
            const errorId = `${inputId}-error`;
            const describedBy = fieldErrors[field.id] ? errorId : undefined;
            const shared = {
              id: inputId,
              "aria-required": field.required || undefined,
              "aria-invalid": Boolean(fieldErrors[field.id]),
              "aria-describedby": describedBy,
            } as const;
            return (
            <div key={field.id}>
              <label htmlFor={inputId} className="block text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5">
                {field.label}{field.required && <span className="text-red-400 ml-0.5" aria-hidden="true">*</span>}
              </label>
              {field.type === "textarea" ? (
                <textarea
                  {...shared}
                  maxLength={5000}
                  value={answers[field.id] ?? ""}
                  onChange={e => setAnswers(prev => ({ ...prev, [field.id]: e.target.value }))}
                  placeholder={field.placeholder}
                  rows={4}
                  className="form-input-light w-full"
                />
              ) : field.type === "select" ? (
                <select
                  {...shared}
                  value={answers[field.id] ?? ""}
                  onChange={e => setAnswers(prev => ({ ...prev, [field.id]: e.target.value }))}
                  className="form-input-light w-full"
                >
                  <option value="">Select an option…</option>
                  {(field.options ?? []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
              ) : field.type === "checkbox" ? (
                <label htmlFor={inputId} className="flex items-center gap-2 cursor-pointer">
                  <input
                    {...shared}
                    type="checkbox"
                    checked={answers[field.id] === "true"}
                    onChange={e => setAnswers(prev => ({ ...prev, [field.id]: e.target.checked ? "true" : "false" }))}
                    className="w-4 h-4 rounded"
                  />
                  <span className="text-sm text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">{field.placeholder || field.label}</span>
                </label>
              ) : (
                <input
                  {...shared}
                  type={field.type}
                  value={answers[field.id] ?? ""}
                  onChange={e => setAnswers(prev => ({ ...prev, [field.id]: e.target.value }))}
                  placeholder={field.placeholder}
                  className="form-input-light w-full"
                />
              )}
              {fieldErrors[field.id] && <p id={errorId} role="alert" className="text-[11px] text-red-700 mt-1">{fieldErrors[field.id]}</p>}
            </div>
            );
          })}

          {/* ─── Estimate Photo Upload ─────────────────────────────── */}
          <div className="border-t border-[var(--border)] pt-5">
            <label className="block text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-2">
              Estimate Photos <span className="font-normal text-[color-mix(in oklab, var(--foreground) 40%, transparent)]">(optional — up to 5)</span>
            </label>
            <p className="text-xs text-[color-mix(in oklab, var(--foreground) 45%, transparent)] mb-3">
              Upload photos of the work area or materials to help with your estimate.
            </p>
            {estimatePhotos.length > 0 && (
              <div className="grid grid-cols-3 gap-2 mb-3">
                {estimatePhotos.map(photo => (
                  <div key={photo.key} className="relative group aspect-square rounded-xl overflow-hidden border border-[var(--border)]">
                    <img src={photo.previewUrl} alt={photo.name} className="w-full h-full object-cover" />
                    <button type="button" aria-label={`Remove photo ${photo.name}`} onClick={() => setEstimatePhotos(prev => prev.filter(p => p.key !== photo.key))}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <X className="w-3 h-3 text-white" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {estimatePhotos.length < 5 ? (
              <div className="flex gap-2">
                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFileChange} />
                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploadingPhoto}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)] hover:bg-[var(--muted)] transition-colors disabled:opacity-50">
                  <Upload className="w-3.5 h-3.5" />{uploadingPhoto ? "Uploading…" : "Upload Photo"}
                </button>
                <button type="button" onClick={() => cameraInputRef.current?.click()} disabled={uploadingPhoto}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)] hover:bg-[var(--muted)] transition-colors disabled:opacity-50">
                  <Camera className="w-3.5 h-3.5" />Take Photo
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-[color-mix(in oklab, var(--foreground) 45%, transparent)]">
                <ImageIcon className="w-3.5 h-3.5" />Maximum 5 photos reached
              </div>
            )}
          </div>

          <Button variant="yellow"
            type="submit"
            className="w-full gradient-amber text-[#221205] border-0 hover:opacity-90"
            disabled={submitMutation.isPending || uploadingPhoto}
            aria-busy={submitMutation.isPending}
          >
            {submitMutation.isPending ? "Submitting…" : "Submit"}
          </Button>
        </form>

        <p className="text-center text-xs text-[color-mix(in oklab, var(--foreground) 25%, transparent)] mt-4">
          Powered by TrueAxis HQ
        </p>
      </div>
    </div>
  );
}
