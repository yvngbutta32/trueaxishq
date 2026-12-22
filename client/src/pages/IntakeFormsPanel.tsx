/**
 * IntakeFormsPanel — Questionnaire & Intake Form Builder
 * Lives inside OutreachPanel as the "Intake Forms" tab.
 * Features:
 *  - Create/edit/delete forms with a drag-free field builder
 *  - Copy public link to clipboard
 *  - View responses with "Convert to Client" action
 */
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  Plus, Trash2, Copy, ExternalLink, ChevronDown, ChevronRight,
  Users, Eye, X, Save, ToggleLeft, ToggleRight, ClipboardList,
  UserPlus, Mail, Phone, AlignLeft, List, CheckSquare, Hash, Calendar, Link2,
} from "lucide-react";

type FieldType = "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "date" | "number";

interface FormField {
  id: string;
  type: FieldType;
  label: string;
  placeholder?: string;
  required: boolean;
  options?: string[];
}

const FIELD_TYPES: { type: FieldType; label: string; icon: React.ElementType }[] = [
  { type: "text", label: "Short Text", icon: AlignLeft },
  { type: "textarea", label: "Long Text", icon: AlignLeft },
  { type: "email", label: "Email", icon: Mail },
  { type: "phone", label: "Phone", icon: Phone },
  { type: "number", label: "Number", icon: Hash },
  { type: "date", label: "Date", icon: Calendar },
  { type: "select", label: "Dropdown", icon: List },
  { type: "checkbox", label: "Checkbox", icon: CheckSquare },
];

function genId() {
  return Math.random().toString(36).slice(2, 10);
}

export default function IntakeFormsPanel() {
  const utils = trpc.useUtils();
  const { data: forms = [], isLoading, isError, refetch } = trpc.intake.listForms.useQuery();
  const { data: settings } = trpc.settings.get.useQuery(undefined, { retry: 1 });
  const bookingUsername = settings?.bookingUsername;
  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingResponsesId, setViewingResponsesId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);

  // Form builder state
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [fields, setFields] = useState<FormField[]>([]);

  const createForm = trpc.intake.createForm.useMutation({
    onSuccess: () => {
      utils.intake.listForms.invalidate();
      toast.success("Form created!");
      resetBuilder();
    },
    onError: (e) => toast.error(e.message),
  });

  const updateForm = trpc.intake.updateForm.useMutation({
    onSuccess: () => {
      utils.intake.listForms.invalidate();
      toast.success("Form updated!");
      resetBuilder();
    },
    onError: (e) => toast.error(e.message),
  });

  const deleteForm = trpc.intake.deleteForm.useMutation({
    onSuccess: () => {
      utils.intake.listForms.invalidate();
      setDeleteTarget(null);
      setViewingResponsesId(current => current === deleteTarget?.id ? null : current);
      setExpandedId(current => current === deleteTarget?.id ? null : current);
      toast.success("Form deleted.");
    },
    onError: (e) => { toast.error(e.message); setDeleteTarget(null); },
  });

  const toggleActive = trpc.intake.updateForm.useMutation({
    onSuccess: () => utils.intake.listForms.invalidate(),
    onError: (e) => toast.error(e.message),
  });

  function resetBuilder() {
    setFormName("");
    setFormDesc("");
    setFields([]);
    setShowCreate(false);
    setEditingId(null);
  }

  function startEdit(form: typeof forms[0]) {
    setEditingId(form.id);
    setFormName(form.name);
    setFormDesc(form.description ?? "");
    try {
      setFields(JSON.parse(form.fields));
    } catch {
      setFields([]);
    }
    setShowCreate(true);
  }

  function addField(type: FieldType) {
    setFields(prev => [...prev, {
      id: genId(),
      type,
      label: FIELD_TYPES.find(f => f.type === type)?.label ?? type,
      placeholder: "",
      required: false,
      options: type === "select" ? ["Option 1", "Option 2"] : undefined,
    }]);
  }

  function updateField(id: string, patch: Partial<FormField>) {
    setFields(prev => prev.map(f => f.id === id ? { ...f, ...patch } : f));
  }

  function removeField(id: string) {
    setFields(prev => prev.filter(f => f.id !== id));
  }

  function handleSave() {
    if (!formName.trim()) { toast.error("Form name is required."); return; }
    if (editingId) {
      updateForm.mutate({ id: editingId, name: formName, description: formDesc, fields });
    } else {
      createForm.mutate({ name: formName, description: formDesc, fields });
    }
  }

  function copyLink(slug: string) {
    const url = `${window.location.origin}/intake/${slug}`;
    navigator.clipboard.writeText(url)
      .then(() => toast.success("Public form link copied!"))
      .catch(() => toast.info(`Link: ${url}`));
  }

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map(i => <Skeleton key={i} className="h-16 rounded-xl" />)}
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-8 text-center">
        <p className="font-semibold text-rose-900">Could not load intake forms.</p>
        <p className="mt-1 text-sm text-rose-900/75">Check your connection and try again.</p>
        <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => void refetch()}>Try again</Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ConfirmDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }} title="Delete intake form?" description={deleteTarget ? `Delete "${deleteTarget.name}"? Its public link stops working and the form can no longer be opened. This cannot be undone.` : ""} confirmLabel="Delete" variant="destructive" onConfirm={() => { if (deleteTarget) deleteForm.mutate({ id: deleteTarget.id }); }} />
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-extrabold text-[var(--foreground)]">Intake Forms</h2>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">Build questionnaires for new client onboarding</p>
        </div>
        <Button variant="yellow"
          size="sm"
          className="gradient-amber text-[#221205] border-0 hover:opacity-90 gap-1.5"
          onClick={() => { resetBuilder(); setShowCreate(true); }}
        >
          <Plus className="w-3.5 h-3.5" />New Form
        </Button>
      </div>

      {/* Form Builder */}
      {showCreate && (
        <div className="bg-white border border-[var(--border)] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[var(--foreground)]">{editingId ? "Edit Form" : "New Intake Form"}</h3>
            <button type="button" onClick={resetBuilder} aria-label="Close form builder" className="rounded p-1 text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-[var(--foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="intake-form-name" className="block text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5">Form Name *</label>
              <input
                id="intake-form-name"
                value={formName}
                onChange={e => setFormName(e.target.value)}
                placeholder="e.g. New Client Questionnaire"
                className="form-input-light w-full"
              />
            </div>
            <div>
              <label htmlFor="intake-form-description" className="block text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5">Description (optional)</label>
              <input
                id="intake-form-description"
                value={formDesc}
                onChange={e => setFormDesc(e.target.value)}
                placeholder="Brief description shown to respondents"
                className="form-input-light w-full"
              />
            </div>
          </div>

          {/* Fields */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">Fields ({fields.length})</span>
            </div>

            {fields.length === 0 && (
              <div className="text-center py-6 text-sm text-[color-mix(in oklab, var(--foreground) 60%, transparent)] border border-dashed border-[var(--border)] rounded-xl">
                Add fields below to build your form
              </div>
            )}

            {fields.map((field, idx) => (
              <div key={field.id} className="bg-[var(--background)] rounded-xl p-3 border border-[var(--border)] space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] w-5 text-center">{idx + 1}</span>
                  <select
                    aria-label={`Field ${idx + 1} type`}
                    value={field.type}
                    onChange={e => updateField(field.id, { type: e.target.value as FieldType })}
                    className="form-input-light text-xs py-1 px-2 flex-shrink-0"
                  >
                    {FIELD_TYPES.map(ft => <option key={ft.type} value={ft.type}>{ft.label}</option>)}
                  </select>
                  <input
                    aria-label={`Field ${idx + 1} label`}
                    value={field.label}
                    onChange={e => updateField(field.id, { label: e.target.value })}
                    placeholder="Field label"
                    className="form-input-light text-xs py-1 flex-1"
                  />
                  <label className="flex items-center gap-1 text-xs text-[color-mix(in oklab, var(--foreground) 50%, transparent)] cursor-pointer flex-shrink-0">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={e => updateField(field.id, { required: e.target.checked })}
                      className="w-3 h-3"
                    />
                    Required
                  </label>
                  <button type="button" onClick={() => removeField(field.id)} aria-label={`Remove field ${field.label}`} className="rounded p-1 text-[color-mix(in oklab, var(--foreground) 30%, transparent)] hover:text-red-400 transition-colors flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {field.type === "select" && (
                  <div className="ml-7">
                    <label className="block text-[10px] text-[color-mix(in oklab, var(--foreground) 70%, transparent)] mb-1">Options (one per line)</label>
                    <textarea
              maxLength={5000}
                      value={(field.options ?? []).join("\n")}
                      onChange={e => updateField(field.id, { options: e.target.value.split("\n").filter(Boolean) })}
                      rows={3}
                      className="form-input-light text-xs w-full"
                      placeholder="Option 1&#10;Option 2&#10;Option 3"
                    />
                  </div>
                )}
              </div>
            ))}

            {/* Add field buttons */}
            <div className="flex flex-wrap gap-2">
              {FIELD_TYPES.map(ft => (
                <button
                  key={ft.type}
                  type="button"
                  onClick={() => addField(ft.type)}
                  className="flex min-h-9 items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)] hover:text-[var(--foreground)] transition-all border border-[var(--border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                >
                  <ft.icon className="w-3 h-3" />
                  {ft.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 justify-end pt-2 border-t border-[var(--border)]">
            <Button size="sm" variant="outline" onClick={resetBuilder}>Cancel</Button>
            <Button variant="yellow"
              size="sm"
              className="gradient-amber text-[#221205] border-0 hover:opacity-90 gap-1.5"
              onClick={handleSave}
              disabled={createForm.isPending || updateForm.isPending}
            >
              <Save className="w-3.5 h-3.5" />
              {createForm.isPending || updateForm.isPending ? "Saving…" : "Save Form"}
            </Button>
          </div>
        </div>
      )}

      {/* Forms list */}
      {forms.length === 0 && !showCreate ? (
        <div className="text-center py-12 bg-white rounded-lg border border-[var(--border)]">
          <ClipboardList className="w-10 h-10 text-[color-mix(in oklab, var(--foreground) 20%, transparent)] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[color-mix(in oklab, var(--foreground) 50%, transparent)]">No intake forms yet</p>
          <p className="text-xs text-[color-mix(in oklab, var(--foreground) 30%, transparent)] mt-1 mb-4">Create your first questionnaire to collect client info</p>
          <Button variant="yellow" size="sm" className="gradient-amber text-[#221205] border-0" onClick={() => setShowCreate(true)}>
            <Plus className="w-3.5 h-3.5 mr-1.5" />Create First Form
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {forms.map(form => {
            let fieldCount = 0;
            try { fieldCount = JSON.parse(form.fields).length; } catch {}
            const isExpanded = expandedId === form.id;
            return (
              <div key={form.id} className="bg-white border border-[var(--border)] rounded-lg overflow-hidden">
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  className="flex items-center gap-3 p-4 cursor-pointer hover:bg-white/3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4922A]"
                  onClick={() => setExpandedId(isExpanded ? null : form.id)}
                  onKeyDown={e => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setExpandedId(isExpanded ? null : form.id); } }}
                >
                  <div className="w-9 h-9 rounded-xl bg-[#D4922A]/15 flex items-center justify-center flex-shrink-0">
                    <ClipboardList className="w-4.5 h-4.5 text-amber-ink" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-[var(--foreground)] truncate">{form.name}</span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 border-0 ${form.active ? "bg-emerald-500/15 text-emerald-400" : "bg-[var(--muted)] text-[color-mix(in oklab, var(--foreground) 40%, transparent)]"}`}
                      >
                        {form.active ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                    <div className="text-xs text-[color-mix(in oklab, var(--foreground) 70%, transparent)] mt-0.5">
                      {fieldCount} field{fieldCount !== 1 ? "s" : ""}
                      {form.description && ` · ${form.description}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 sm:gap-1.5 flex-shrink-0" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => toggleActive.mutate({ id: form.id, active: !form.active })}
                      className="rounded p-2 min-h-9 min-w-9 flex items-center justify-center text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-[var(--foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                      aria-label={form.active ? `Deactivate form ${form.name}` : `Activate form ${form.name}`}
                      title={form.active ? "Deactivate" : "Activate"}
                    >
                      {form.active ? <ToggleRight className="w-4 h-4 text-emerald-400" aria-hidden="true" /> : <ToggleLeft className="w-4 h-4" aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => form.publicSlug && copyLink(form.publicSlug)}
                      className="rounded p-2 min-h-9 min-w-9 flex items-center justify-center text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-[var(--foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                      aria-label={`Copy public link for ${form.name}`}
                      title="Copy public link"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {form.publicSlug && (
                      <a
                        href={`/intake/${form.publicSlug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded p-2 min-h-9 min-w-9 flex items-center justify-center text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-[var(--foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                        aria-label={`Preview form ${form.name} in a new tab`}
                        title="Preview form"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                    {bookingUsername && (
                      <a
                        href={`/book/${bookingUsername}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hidden sm:flex rounded p-2 min-h-9 min-w-9 items-center justify-center text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-amber-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                        aria-label="Open booking page in a new tab"
                        title="Open booking page (send to clients after intake)"
                      >
                        <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setViewingResponsesId(viewingResponsesId === form.id ? null : form.id)}
                      className="rounded p-2 min-h-9 min-w-9 flex items-center justify-center text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-[var(--foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                      aria-label={`View responses for ${form.name}`}
                      aria-expanded={viewingResponsesId === form.id}
                      title="View responses"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(form)}
                      className="rounded p-2 min-h-9 min-w-9 flex items-center justify-center text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-[var(--foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                      aria-label={`Edit form ${form.name}`}
                      title="Edit form"
                    >
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ id: form.id, name: form.name })}
                      className="rounded p-2 min-h-9 min-w-9 flex items-center justify-center text-[color-mix(in oklab, var(--foreground) 30%, transparent)] hover:text-red-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                      aria-label={`Delete form ${form.name}`}
                      title="Delete form"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {isExpanded ? <ChevronDown className="w-4 h-4 text-[color-mix(in oklab, var(--foreground) 40%, transparent)] flex-shrink-0" /> : <ChevronRight className="w-4 h-4 text-[color-mix(in oklab, var(--foreground) 40%, transparent)] flex-shrink-0" />}
                </div>

                {/* Responses panel */}
                {viewingResponsesId === form.id && (
                  <ResponsesView formId={form.id} formFields={form.fields} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ResponsesView({ formId, formFields }: { formId: number; formFields: string }) {
  const utils = trpc.useUtils();
  const { data: responses = [], isLoading } = trpc.intake.getResponses.useQuery({ formId });
  const createClient = trpc.clients.create.useMutation({
    onSuccess: () => {
      utils.clients.list.invalidate();
      toast.success("Client created from intake response!");
    },
    onError: (e) => toast.error(e.message),
  });

  let parsedFields: FormField[] = [];
  try { parsedFields = JSON.parse(formFields); } catch {}

  const emailField = parsedFields.find(f => f.type === "email");
  const phoneField = parsedFields.find(f => f.type === "phone");

  function convertToClient(response: typeof responses[0]) {
    let answers: Record<string, string> = {};
    try { answers = JSON.parse(response.answers); } catch {}
    const email = emailField ? answers[emailField.id] : response.respondentEmail;
    const phone = phoneField ? answers[phoneField.id] : undefined;
    createClient.mutate({
      name: response.respondentName || "Intake Respondent",
      email: email || undefined,
      phone: phone || undefined,
      notes: `Converted from intake form response on ${new Date(response.createdAt).toLocaleDateString()}`,
      status: "prospect",
    });
  }

  if (isLoading) return <div className="px-4 pb-4"><Skeleton className="h-20 rounded-xl" /></div>;

  return (
    <div className="border-t border-[var(--border)] px-4 pb-4 pt-3 space-y-3">
      <div className="flex items-center gap-2">
        <Users className="w-3.5 h-3.5 text-[color-mix(in oklab, var(--foreground) 40%, transparent)]" />
        <span className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">{responses.length} Response{responses.length !== 1 ? "s" : ""}</span>
      </div>
      {responses.length === 0 ? (
        <p className="text-xs text-[color-mix(in oklab, var(--foreground) 30%, transparent)] text-center py-3">No responses yet. Share the public link to collect responses.</p>
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {responses.map(r => {
            let answers: Record<string, string> = {};
            try { answers = JSON.parse(r.answers); } catch {}
            return (
              <div key={r.id} className="bg-[var(--background)] rounded-xl p-3 border border-[var(--muted)]">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <span className="text-xs font-semibold text-[var(--foreground)]">{r.respondentName || "Anonymous"}</span>
                    {r.respondentEmail && <span className="text-[10px] text-[color-mix(in oklab, var(--foreground) 70%, transparent)] ml-2">{r.respondentEmail}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">{new Date(r.createdAt).toLocaleDateString()}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 text-[10px] px-2 gap-1"
                      onClick={() => convertToClient(r)}
                      disabled={createClient.isPending}
                    >
                      <UserPlus className="w-3 h-3" />Convert to Client
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {parsedFields.slice(0, 4).map(f => (
                    <div key={f.id} className="text-[10px]">
                      <span className="text-[color-mix(in oklab, var(--foreground) 40%, transparent)]">{f.label}: </span>
                      <span className="text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">{answers[f.id] || "—"}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
