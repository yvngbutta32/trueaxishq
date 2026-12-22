import { useState, useCallback } from "react";
import { BookOpen, Lock, Search } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useFeatureAllowed, featureLockToast } from "@/components/FeatureLock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  FileText, Plus, Send, Trash2, Eye, CheckCircle, Clock, XCircle,
  DollarSign, Pencil, ArrowRight, Copy, ExternalLink, Sparkles, Loader2, Layers,
} from "lucide-react";

const STATUS_COLORS: Record<string, string> = {
  draft: "color-mix(in oklab, var(--foreground) 30%, transparent)",
  sent: "#2a3e63",
  viewed: "#D4922A",
  signed: "#5C9275",
  declined: "#C0392B",
};
const STATUS_ICONS: Record<string, any> = {
  draft: Clock, sent: Send, viewed: Eye, signed: CheckCircle, declined: XCircle,
};

type LineItem = { id: string; name: string; description: string; qty: number; unitPrice: number; total: number };
type PackageOption = { id: string; name: string; description: string; recommended?: boolean; lineItems: LineItem[] };
type ProposalForm = {
  clientName: string; clientEmail: string; title: string; scope: string;
  lineItems: LineItem[]; packageOptions: PackageOption[]; taxRate: string; currency: string; validUntil: string; notes: string;
};

const newLineItem = (): LineItem => ({ id: crypto.randomUUID(), name: "", description: "", qty: 1, unitPrice: 0, total: 0 });
type PriceBookUnit = "job" | "hour" | "day" | "sq_ft" | "linear_ft" | "each" | "month" | "visit";
const PRICE_BOOK_UNITS: PriceBookUnit[] = ["job", "hour", "day", "sq_ft", "linear_ft", "each", "month", "visit"];

const newPackageOption = (name = ""): PackageOption => ({ id: crypto.randomUUID(), name, description: "", lineItems: [newLineItem()] });
const EMPTY_FORM: ProposalForm = {
  clientName: "", clientEmail: "", title: "", scope: "", lineItems: [newLineItem()], packageOptions: [],
  taxRate: "0", currency: "USD", validUntil: "", notes: "",
};

export default function Proposals() {
  const priceBookAllowed = useFeatureAllowed("priceBook");
  const utils = trpc.useUtils();
  const { data: proposalList = [], isLoading, isError, refetch } = trpc.proposals.list.useQuery();
  const [priceBookOpen, setPriceBookOpen] = useState(false);
  const [priceBookSearch, setPriceBookSearch] = useState("");
  const [newPriceItem, setNewPriceItem] = useState<{ name: string; category: string; unit: PriceBookUnit; unitPrice: string }>({ name: "", category: "service", unit: "job", unitPrice: "" });
  const { data: priceBookItems = [], refetch: refetchPriceBook } = trpc.priceBook.list.useQuery(undefined, { enabled: priceBookOpen });
  const priceBookCreateMut = trpc.priceBook.create.useMutation({
    onSuccess: () => { setNewPriceItem({ name: "", category: "service", unit: "job", unitPrice: "" }); refetchPriceBook(); toast.success("Price book item saved."); },
    onError: (error: any) => toast.error(error?.shape?.message ?? "Could not save the item."),
  });
  const priceBookRemoveMut = trpc.priceBook.remove.useMutation({
    onSuccess: () => refetchPriceBook(),
    onError: (error: any) => toast.error(error?.shape?.message ?? "Could not remove the item."),
  });
  const createMut = trpc.proposals.create.useMutation({
    onSuccess: () => { utils.proposals.list.invalidate(); toast.success("Proposal created"); setOpen(false); setEditingId(null); setForm(EMPTY_FORM); },
    onError: e => toast.error(e.message),
  });
  const updateMut = trpc.proposals.update.useMutation({
    onSuccess: () => { utils.proposals.list.invalidate(); toast.success("Proposal draft updated"); setOpen(false); setEditingId(null); setForm(EMPTY_FORM); },
    onError: e => toast.error(e.message),
  });
  const deleteMut = trpc.proposals.delete.useMutation({
    onSuccess: () => { utils.proposals.list.invalidate(); toast.success("Proposal deleted"); },
    onError: e => toast.error(e.message),
  });
  const sendMut = trpc.proposals.send.useMutation({
    onSuccess: (data) => {
      utils.proposals.list.invalidate();
      data.emailAccepted ? toast.success("Proposal email was accepted by configured SMTP.") : toast.info("Proposal remains draft; no configured SMTP acceptance was recorded.");
      if (data.link) { navigator.clipboard.writeText(data.link).catch(() => {}); toast.info("Link copied to clipboard"); }
    },
    onError: e => toast.error(e.message),
  });
  const convertMut = trpc.proposals.convertToInvoice.useMutation({
    onSuccess: (data) => { utils.proposals.list.invalidate(); toast.success(`Invoice ${data.invoiceNumber} created`); },
    onError: e => toast.error(e.message),
  });
  const duplicateMut = trpc.proposals.duplicate.useMutation({
    onSuccess: () => { utils.proposals.list.invalidate(); toast.success("Draft copy created without client or sharing details."); },
    onError: e => toast.error(e.message),
  });
  const aiGenerateMut = trpc.ai.generateProposal.useMutation({
    onSuccess: (data) => {
      const d = data.draft;
      const scopeParts: string[] = [];
      if (d.executiveSummary) scopeParts.push(d.executiveSummary);
      if (d.scopeOfWork?.length) scopeParts.push("\n\nScope of Work:\n" + d.scopeOfWork.map((s: string) => `• ${s}`).join("\n"));
      if (d.timeline) scopeParts.push(`\n\nTimeline: ${d.timeline}`);
      if (d.deliverables?.length) scopeParts.push("\n\nDeliverables:\n" + d.deliverables.map((s: string) => `• ${s}`).join("\n"));

      const lineItems: LineItem[] = (d.lineItems ?? []).map((li: { name?: string; description?: string; qty?: number; unitPrice?: number }) => ({
        id: crypto.randomUUID(),
        name: li.name ?? "",
        description: li.description ?? "",
        qty: li.qty ?? 1,
        unitPrice: li.unitPrice ?? 0,
        total: (li.qty ?? 1) * (li.unitPrice ?? 0),
      }));

      const validUntilDate = new Date();
      validUntilDate.setDate(validUntilDate.getDate() + (d.validDays ?? 30));
      const validUntil = validUntilDate.toISOString().split("T")[0];

      setForm(prev => ({
        ...prev,
        title: d.title ?? prev.title,
        scope: scopeParts.join(""),
        lineItems: lineItems.length > 0 ? lineItems : prev.lineItems,
        taxRate: String(d.taxRate ?? prev.taxRate),
        notes: d.terms ?? prev.notes,
        validUntil,
      }));

      setAiOpen(false);
      setAiBrief("");
      toast.success("Proposal draft generated — review and adjust before sending");
    },
    onError: e => toast.error(`AI generation failed: ${e.message}`),
  });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ProposalForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);

  // AI Writer state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBrief, setAiBrief] = useState("");

  const { data: previewProposal } = trpc.proposals.get.useQuery({ id: previewId! }, { enabled: previewId !== null });

  const subtotal = form.lineItems.reduce((s, li) => s + li.total, 0);
  const taxAmt = subtotal * (parseFloat(form.taxRate || "0") / 100);
  const total = subtotal + taxAmt;

  const insertFromPriceBook = useCallback((item: { name: string; description?: string | null; unitPrice: string }) => {
    const price = parseFloat(String(item.unitPrice)) || 0;
    setForm(p => ({ ...p, lineItems: [...p.lineItems, { id: crypto.randomUUID(), name: item.name, description: item.description ?? "", qty: 1, unitPrice: price, total: price }] }));
    toast.success(`Added "${item.name}" to the proposal.`);
  }, []);

  function updateLineItem(id: string, field: keyof LineItem, value: string | number) {
    setForm(p => ({
      ...p,
      lineItems: p.lineItems.map(li => {
        if (li.id !== id) return li;
        const updated = { ...li, [field]: value };
        if (field === "qty" || field === "unitPrice") updated.total = updated.qty * updated.unitPrice;
        return updated;
      }),
    }));
  }

  function updatePackageLineItem(packageId: string, itemId: string, field: keyof LineItem, value: string | number) {
    setForm(p => ({ ...p, packageOptions: p.packageOptions.map(option => option.id !== packageId ? option : {
      ...option,
      lineItems: option.lineItems.map(item => {
        if (item.id !== itemId) return item;
        const updated = { ...item, [field]: value };
        if (field === "qty" || field === "unitPrice") updated.total = updated.qty * updated.unitPrice;
        return updated;
      }),
    }) }));
  }

  function handleSubmit() {
    if (!form.clientName.trim()) return toast.error("Client name is required");
    if (!form.title.trim()) return toast.error("Proposal title is required");
    if (!form.packageOptions.length && form.lineItems.some(li => !li.name.trim())) return toast.error("All line items need a name");
    if (form.packageOptions.length && (form.packageOptions.length < 2 || form.packageOptions.some(option => !option.name.trim() || option.lineItems.some(item => !item.name.trim())))) return toast.error("Add a name and at least one named item to each package.");
    const proposalInput = {
      clientName: form.clientName, clientEmail: form.clientEmail || undefined,
      title: form.title, scope: form.scope || undefined,
      lineItems: form.packageOptions.length ? [] : form.lineItems,
      packageOptions: form.packageOptions.length ? form.packageOptions : undefined,
      taxRate: parseFloat(form.taxRate || "0"),
      currency: form.currency, validUntil: form.validUntil || undefined, notes: form.notes || undefined,
    };
    if (editingId !== null) {
      updateMut.mutate({ ...proposalInput, id: editingId, packageOptions: form.packageOptions, validUntil: form.validUntil || null });
    } else {
      createMut.mutate(proposalInput);
    }
  }

  function handleAiGenerate() {
    if (aiBrief.trim().length < 10) return toast.error("Please describe the project in at least 10 characters");
    aiGenerateMut.mutate({
      brief: aiBrief.trim(),
      clientName: form.clientName || undefined,
      currency: form.currency,
    });
  }

  function openNewProposal() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setOpen(true);
  }

  function openEditProposal(proposal: typeof proposalList[number]) {
    let lineItems: LineItem[] = [newLineItem()];
    let packageOptions: PackageOption[] = [];
    try {
      const parsed = JSON.parse(proposal.lineItems || "[]");
      if (Array.isArray(parsed) && parsed.length) lineItems = parsed.map((item: Partial<LineItem>) => ({ id: item.id || crypto.randomUUID(), name: item.name || "", description: item.description || "", qty: item.qty ?? 1, unitPrice: item.unitPrice ?? 0, total: item.total ?? 0 }));
    } catch { /* use the fresh line item fallback */ }
    try {
      const parsed = JSON.parse(proposal.packageOptions || "[]");
      if (Array.isArray(parsed)) packageOptions = parsed.map((option: Partial<PackageOption>) => ({ id: option.id || crypto.randomUUID(), name: option.name || "", description: option.description || "", recommended: option.recommended === true ? true : undefined, lineItems: Array.isArray(option.lineItems) ? option.lineItems.map((item: Partial<LineItem>) => ({ id: item.id || crypto.randomUUID(), name: item.name || "", description: item.description || "", qty: item.qty ?? 1, unitPrice: item.unitPrice ?? 0, total: item.total ?? 0 })) : [newLineItem()] }));
    } catch { /* no package options to edit */ }
    setForm({ clientName: proposal.clientName || "", clientEmail: proposal.clientEmail || "", title: proposal.title, scope: proposal.scope || "", lineItems, packageOptions, taxRate: String(proposal.taxRate || "0"), currency: proposal.currency || "USD", validUntil: proposal.validUntil || "", notes: proposal.notes || "" });
    setEditingId(proposal.id);
    setOpen(true);
  }

  const stats = {
    total: proposalList.length,
    draft: proposalList.filter(p => p.status === "draft").length,
    signed: proposalList.filter(p => p.status === "signed").length,
    totalValue: proposalList.filter(p => p.status === "signed").reduce((s, p) => s + (parseFloat(String(p.total)) || 0), 0),
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[color-mix(in oklab, var(--foreground) 95%, transparent)]">Proposals</h1>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] mt-0.5">Send professional proposals — clients sign online and you convert to invoice in one click</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => { setForm(EMPTY_FORM); setAiOpen(true); setOpen(true); }}
            variant="outline"
            className="border-[rgba(212,146,42,0.4)] text-amber-ink hover:bg-[rgba(212,146,42,0.1)] hover:border-[#D4922A] font-semibold gap-2"
          >
            <Sparkles className="w-4 h-4" /> Generate with AI
          </Button>
          <Button onClick={openNewProposal} className="bg-[#2a3e63] hover:bg-[#2a3e63] text-white font-semibold gap-2">
            <Plus className="w-4 h-4" /> New Proposal
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {[
          { label: "Total", value: stats.total, color: "#2a3e63" },
          { label: "Drafts", value: stats.draft, color: "color-mix(in oklab, var(--foreground) 40%, transparent)" },
          { label: "Signed", value: stats.signed, color: "#5C9275" },
          { label: "Signed Value", value: `$${stats.totalValue.toLocaleString(undefined,{maximumFractionDigits:0})}`, color: "var(--brand-pine-ink)" },
        ].map(s => (
          <div key={s.label} className="bg-white border border-[color-mix(in oklab, var(--foreground) 8%, transparent)] rounded-xl p-4 text-center">
            <p className="text-xl font-bold" style={{ color: s.color }}>{s.value}</p>
            <p className="text-xs text-[color-mix(in oklab, var(--foreground) 45%, transparent)] mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      {/* List */}
      {isLoading ? (
        <div className="space-y-3">{[1,2,3].map(i => <div key={i} className="h-20 rounded-xl bg-white animate-pulse" />)}</div>
      ) : isError ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-8 text-center">
          <p className="font-semibold text-rose-900">Could not load proposals.</p>
          <p className="mt-1 text-sm text-rose-900/75">Check your connection and try again.</p>
          <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => void refetch()}>Try again</Button>
        </div>
      ) : proposalList.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 rounded-lg bg-[rgba(59,130,246,0.12)] flex items-center justify-center mb-4">
            <FileText className="w-8 h-8 text-[var(--brand-navy-ink)]" />
          </div>
          <h3 className="text-lg font-semibold text-[color-mix(in oklab, var(--foreground) 85%, transparent)] mb-2">No proposals yet</h3>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 45%, transparent)] mb-6 max-w-sm">Create a proposal with your scope, line items, and pricing. Send it to clients for electronic signature.</p>
          <div className="flex gap-3">
            <Button
              onClick={() => { setForm(EMPTY_FORM); setAiOpen(true); setOpen(true); }}
              variant="outline"
              className="border-[rgba(212,146,42,0.4)] text-amber-ink hover:bg-[rgba(212,146,42,0.1)] font-semibold gap-2"
            >
              <Sparkles className="w-4 h-4" /> Generate with AI
            </Button>
            <Button onClick={openNewProposal} className="bg-[#2a3e63] hover:bg-[#2a3e63] text-white font-semibold gap-2">
              <Plus className="w-4 h-4" /> Create First Proposal
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {proposalList.map(p => {
            const StatusIcon = STATUS_ICONS[p.status] ?? Clock;
            const statusColor = STATUS_COLORS[p.status] ?? "color-mix(in oklab, var(--foreground) 40%, transparent)";
            return (
              <div key={p.id} className="group flex items-center gap-4 bg-white border border-[color-mix(in oklab, var(--foreground) 7.0%, transparent)] rounded-xl px-5 py-4 hover:border-[rgba(59,130,246,0.3)] transition-all">
                <div className="w-10 h-10 rounded-xl bg-[rgba(59,130,246,0.1)] flex items-center justify-center flex-shrink-0">
                  <FileText className="w-5 h-5 text-[var(--brand-navy-ink)]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-[color-mix(in oklab, var(--foreground) 90%, transparent)] truncate">{p.title}</h3>
                    <Badge variant="outline" className="text-xs capitalize flex items-center gap-1 flex-shrink-0" style={{ borderColor: `color-mix(in oklab, ${statusColor} 25%, transparent)`, color: statusColor }}>
                      <StatusIcon className="w-3 h-3" />{p.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-[color-mix(in oklab, var(--foreground) 45%, transparent)] mt-0.5">{p.clientName}{p.clientEmail ? ` · ${p.clientEmail}` : ""} · Created {new Date(p.createdAt).toLocaleDateString()}</p>
                  {p.status === "declined" && p.declineReason && <p className="mt-2 rounded-lg border border-rose-100 bg-rose-50 px-2.5 py-2 text-xs leading-5 text-rose-900"><span className="font-semibold">Client note:</span> {p.declineReason}</p>}
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="font-bold text-[color-mix(in oklab, var(--foreground) 90%, transparent)]">${(parseFloat(String(p.total)) || 0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</p>
                  {p.validUntil && <p className="text-xs text-[color-mix(in oklab, var(--foreground) 40%, transparent)]">Valid until {p.validUntil}</p>}
                </div>
                <div className="flex flex-wrap justify-end gap-1 transition-opacity sm:opacity-60 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  <button type="button" aria-label={`Preview proposal ${p.title}`} onClick={() => setPreviewId(p.id)} title="Preview" className="p-2 rounded-lg hover:bg-white text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-[color-mix(in oklab, var(--foreground) 90%, transparent)] transition-colors"><Eye className="w-4 h-4" /></button>
                  {p.status === "draft" && (
                    <button type="button" aria-label={`Send proposal ${p.title}`} onClick={() => sendMut.mutate({ id: p.id, origin: window.location.origin })} title="Send" className="p-2 rounded-lg hover:bg-[rgba(59,130,246,0.15)] text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-[var(--brand-navy-ink)] transition-colors"><Send className="w-4 h-4" /></button>
                  )}
                  {p.status === "signed" && !p.linkedInvoiceId && (
                    <button type="button" aria-label={`Convert proposal ${p.title} to invoice`} onClick={() => convertMut.mutate({ id: p.id })} title="Convert to Invoice" className="p-2 rounded-lg hover:bg-[rgba(30,107,69,0.15)] text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-[var(--brand-pine-ink)] transition-colors"><ArrowRight className="w-4 h-4" /></button>
                  )}
                  {p.token && (
                    <button type="button" aria-label={`Copy secure link for proposal ${p.title}`} onClick={() => { const url = `${window.location.origin}/proposal/${p.token}`; navigator.clipboard.writeText(url).then(() => toast.success("Link copied")).catch(() => toast.error("Copy failed.")); }} title="Copy link" className="p-2 rounded-lg hover:bg-white text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-[color-mix(in oklab, var(--foreground) 90%, transparent)] transition-colors"><Copy className="w-4 h-4" /></button>
                  )}
                  {p.status === "draft" && <button type="button" aria-label={`Edit draft proposal ${p.title}`} onClick={() => openEditProposal(p)} title="Edit draft" className="p-2 rounded-lg hover:bg-white text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-[var(--brand-navy-ink)] transition-colors"><Pencil className="w-4 h-4" /></button>}
                  <button type="button" aria-label={`Duplicate proposal ${p.title}`} onClick={() => duplicateMut.mutate({ id: p.id })} disabled={duplicateMut.isPending} title="Duplicate as a fresh draft" className="p-2 rounded-lg hover:bg-white text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-[var(--brand-navy-ink)] disabled:opacity-50 transition-colors"><FileText className="w-4 h-4" /></button>
                  <button type="button" aria-label={`Delete proposal ${p.title}`} onClick={() => setDeleteConfirm(p.id)} title="Delete" className="p-2 rounded-lg hover:bg-[rgba(255,80,80,0.12)] text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-red-400 transition-colors"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* AI Writer Modal (shown before Create Dialog) */}
      <Dialog open={aiOpen} onOpenChange={v => { setAiOpen(v); if (!v && !open) setAiBrief(""); }}>
        <DialogContent className="bg-white border-[rgba(212,146,42,0.25)] text-[color-mix(in oklab, var(--foreground) 95%, transparent)] max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-ink" />
              <span>AI Proposal Writer</span>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="bg-[rgba(212,146,42,0.08)] border border-[rgba(212,146,42,0.2)] rounded-xl p-4">
              <p className="text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)] leading-relaxed">
                Describe the project and the AI will generate a complete proposal — title, scope of work, timeline, deliverables, line items, and payment terms. You can review and adjust everything before sending.
              </p>
            </div>
            <div>
              <label className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Project Brief *</label>
              <Textarea
                value={aiBrief}
                onChange={e => setAiBrief(e.target.value)}
                placeholder="e.g. Build a 5-page website for a local bakery. Includes homepage, about, menu, gallery, and contact form. Need responsive design, SEO optimization, and a CMS so they can update content themselves. Budget around $3,500."
                rows={6}
                className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] resize-none focus:border-[rgba(212,146,42,0.5)]"
              />
              <p className="text-xs text-[color-mix(in oklab, var(--foreground) 35%, transparent)] mt-1">{aiBrief.length} / 2000 characters</p>
            </div>
            {form.clientName && (
              <p className="text-xs text-[color-mix(in oklab, var(--foreground) 50%, transparent)]">
                Generating for client: <span className="text-[color-mix(in oklab, var(--foreground) 80%, transparent)] font-medium">{form.clientName}</span>
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setAiOpen(false); setOpen(false); }} className="text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Cancel</Button>
            <Button
              onClick={handleAiGenerate}
              disabled={aiGenerateMut.isPending || aiBrief.trim().length < 10}
              className="bg-[#D4922A] hover:bg-[#7a5210] hover:text-white text-[#221205] font-semibold gap-2 min-w-[140px]"
            >
              {aiGenerateMut.isPending ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Generating…</>
              ) : (
                <><Sparkles className="w-4 h-4" /> Generate Draft</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Price Book Dialog */}
      <Dialog open={priceBookOpen} onOpenChange={setPriceBookOpen}>
        <DialogContent className="bg-white border-[color-mix(in oklab, var(--foreground) 10%, transparent)] text-[color-mix(in oklab, var(--foreground) 95%, transparent)] max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-[var(--brand-navy-ink)]" /> Price book</DialogTitle>
          </DialogHeader>
          <p className="text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Reusable services and materials for fast, consistent quoting. Tap an item to add it to this proposal.</p>
          <div className="relative mt-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[color-mix(in oklab, var(--foreground) 35%, transparent)]" />
            <Input aria-label="Search price book items" value={priceBookSearch} onChange={event => setPriceBookSearch(event.target.value)} placeholder="Search items or categories…" className="pl-9 border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-sm" />
          </div>
          <div className="mt-3 space-y-2">
            {priceBookItems
              .filter(item => !priceBookSearch.trim() || `${item.name} ${item.category} ${item.description ?? ""}`.toLowerCase().includes(priceBookSearch.trim().toLowerCase()))
              .map(item => (
                <div key={item.id} className="flex items-center gap-3 rounded-xl border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] p-3">
                  <button type="button" onClick={() => { insertFromPriceBook(item); setPriceBookOpen(false); }} className="min-w-0 flex-1 text-left" aria-label={`Add ${item.name} to the proposal`}>
                    <p className="truncate text-sm font-semibold text-[var(--foreground)]">{item.name}</p>
                    <p className="mt-0.5 truncate text-xs text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">{item.category} · {item.unit.replaceAll("_", " ")}{item.description ? ` · ${item.description}` : ""}</p>
                  </button>
                  <span className="shrink-0 text-sm font-bold text-[var(--foreground)]">${parseFloat(String(item.unitPrice)).toFixed(2)}</span>
                  <button type="button" aria-label={`Remove ${item.name} from the price book`} onClick={() => priceBookRemoveMut.mutate({ id: item.id })} className="shrink-0 rounded p-1 text-[color-mix(in oklab, var(--foreground) 35%, transparent)] hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            {!priceBookItems.length && <p className="rounded-xl bg-[var(--background)] p-4 text-center text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">No items yet. Add your first reusable service or material below.</p>}
          </div>
          <div className="mt-4 rounded-xl border border-dashed border-[color-mix(in oklab, var(--foreground) 18%, transparent)] p-3">
            <p className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Add a new price book item</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Input aria-label="New price book item name" value={newPriceItem.name} onChange={event => setNewPriceItem(p => ({ ...p, name: event.target.value }))} placeholder="Item name" className="border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-sm" />
              <Input aria-label="New price book item category" value={newPriceItem.category} onChange={event => setNewPriceItem(p => ({ ...p, category: event.target.value }))} placeholder="Category" className="border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-sm" />
              <div className="relative">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[color-mix(in oklab, var(--foreground) 40%, transparent)] text-xs">$</span>
                <Input aria-label="New price book item price" value={newPriceItem.unitPrice} onChange={event => setNewPriceItem(p => ({ ...p, unitPrice: event.target.value }))} type="number" min="0" placeholder="Price" className="pl-5 border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-sm" />
              </div>
              <select aria-label="New price book item unit" value={newPriceItem.unit} onChange={event => setNewPriceItem(p => ({ ...p, unit: event.target.value as typeof newPriceItem.unit }))} className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 12%, transparent)] bg-white px-3 text-sm text-[var(--foreground)]">
                {PRICE_BOOK_UNITS.map(unit => <option key={unit} value={unit}>{unit.replaceAll("_", " ")}</option>)}
              </select>
            </div>
            <Button type="button" size="sm" disabled={!newPriceItem.name.trim() || !newPriceItem.unitPrice} onClick={() => priceBookCreateMut.mutate({ name: newPriceItem.name.trim(), category: newPriceItem.category.trim() || "service", unit: newPriceItem.unit, unitPrice: parseFloat(newPriceItem.unitPrice) || 0 })} className="mt-2 bg-[#2a3e63] text-white hover:bg-[#2a3e63]">Save item</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={open} onOpenChange={v => { setOpen(v); if (!v) { setForm(EMPTY_FORM); setEditingId(null); setAiOpen(false); setAiBrief(""); } }}>
        <DialogContent className="bg-white border-[color-mix(in oklab, var(--foreground) 10%, transparent)] text-[color-mix(in oklab, var(--foreground) 95%, transparent)] max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <DialogTitle>{editingId !== null ? "Edit Proposal Draft" : "New Proposal"}</DialogTitle>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                className="flex items-center gap-1.5 text-xs font-semibold text-amber-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] rounded-lg hover:text-[#e1c07e] bg-[rgba(212,146,42,0.1)] hover:bg-[rgba(212,146,42,0.18)] border border-[rgba(212,146,42,0.25)] rounded-lg px-3 py-1.5 transition-all"
              >
                <Sparkles className="w-3.5 h-3.5" /> Generate with AI
              </button>
            </div>
          </DialogHeader>
          <div className="space-y-5 py-2">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="proposal-client-name" className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Client Name *</label>
                <Input id="proposal-client-name" value={form.clientName} onChange={e => setForm(p => ({...p, clientName: e.target.value}))} placeholder="Jane Smith" className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)]" />
              </div>
              <div>
                <label htmlFor="proposal-client-email" className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Client Email</label>
                <Input id="proposal-client-email" value={form.clientEmail} onChange={e => setForm(p => ({...p, clientEmail: e.target.value}))} placeholder="jane@example.com" type="email" className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)]" />
              </div>
            </div>
            <div>
              <label htmlFor="proposal-title" className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Proposal Title *</label>
              <Input id="proposal-title" value={form.title} onChange={e => setForm(p => ({...p, title: e.target.value}))} placeholder="e.g. Brand Strategy Package — Q3 2025" className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)]" />
            </div>
            <div>
              <label htmlFor="proposal-scope" className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Scope of Work</label>
              <Textarea id="proposal-scope" value={form.scope} onChange={e => setForm(p => ({...p, scope: e.target.value}))} placeholder="Describe what's included, deliverables, timeline..." rows={4} className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] resize-none" />
            </div>

            {/* Line Items */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Line Items</label>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => setForm(p => ({...p, lineItems: [...p.lineItems, newLineItem()]}))} className="text-xs text-[var(--brand-navy-ink)] hover:text-[#7290B8] flex items-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] rounded">
                    <Plus className="w-3 h-3" /> Add Line
                  </button>
                  <button type="button" onClick={() => priceBookAllowed === false ? toast.info(featureLockToast("priceBook")) : setPriceBookOpen(true)} title={priceBookAllowed === false ? "Price book is a Pro-plan feature" : "Insert from your price book"} className={`text-xs flex items-center gap-1 transition-colors ${priceBookAllowed === false ? "text-[var(--muted-foreground)]" : "text-[var(--brand-navy-ink)] hover:text-[#7290B8]"}`}>
                    {priceBookAllowed === false ? <Lock className="w-3 h-3" /> : <BookOpen className="w-3 h-3" />} Price book{priceBookAllowed === false ? " (Pro)" : ""}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {form.lineItems.map((li, idx) => (
                  <div key={li.id} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-5">
                      <Input value={li.name} onChange={e => updateLineItem(li.id, "name", e.target.value)} placeholder="Item name" className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] text-sm" />
                    </div>
                    <div className="col-span-2">
                      <Input value={li.qty} onChange={e => updateLineItem(li.id, "qty", parseFloat(e.target.value) || 0)} type="number" min="0" placeholder="Qty" className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] text-sm" />
                    </div>
                    <div className="col-span-3">
                      <div className="relative">
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[color-mix(in oklab, var(--foreground) 40%, transparent)] text-xs">$</span>
                        <Input value={li.unitPrice} onChange={e => updateLineItem(li.id, "unitPrice", parseFloat(e.target.value) || 0)} type="number" min="0" placeholder="Price" className="pl-5 bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] text-sm" />
                      </div>
                    </div>
                    <div className="col-span-1 text-right text-sm font-semibold text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">${li.total.toFixed(0)}</div>
                    <div className="col-span-1 flex justify-end">
                      {form.lineItems.length > 1 && (
                        <button type="button" onClick={() => setForm(p => ({...p, lineItems: p.lineItems.filter(l => l.id !== li.id)}))} aria-label={`Remove line item ${idx + 1}: ${li.name || "unnamed"}`} className="p-1 rounded hover:bg-[rgba(255,80,80,0.12)] text-[color-mix(in oklab, var(--foreground) 30%, transparent)] hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {/* Totals */}
              <div className="mt-3 pt-3 border-t border-[color-mix(in oklab, var(--foreground) 8%, transparent)] space-y-1">
                <div className="flex justify-between text-sm text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">
                  <span>Subtotal</span><span>${subtotal.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between text-sm text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">
                  <div className="flex items-center gap-2">
                    <span>Tax</span>
                    <div className="relative">
                      <Input value={form.taxRate} onChange={e => setForm(p => ({...p, taxRate: e.target.value}))} type="number" min="0" max="100" className="w-16 h-6 text-xs bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] px-2" />
                    </div>
                    <span>%</span>
                  </div>
                  <span>${taxAmt.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-[color-mix(in oklab, var(--foreground) 95%, transparent)] text-base pt-1">
                  <span>Total</span><span className="text-[var(--brand-pine-ink)]">${total.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <section className="rounded-xl border border-violet-200 bg-violet-50/55 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2"><Layers className="h-4 w-4 text-violet-700" /><h3 className="text-sm font-semibold text-violet-950">Client-selectable packages</h3></div>
                  <p className="mt-1 text-xs leading-5 text-violet-900/75">Offer two or three alternatives. The client chooses one on the secure proposal link before signing. This does not request payment or create a job.</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => setForm(p => ({ ...p, packageOptions: p.packageOptions.length ? [] : [newPackageOption("Option 1"), newPackageOption("Option 2")], lineItems: p.packageOptions.length && !p.lineItems.length ? [newLineItem()] : p.lineItems }))} className="border-violet-200 text-violet-800 hover:bg-violet-100">{form.packageOptions.length ? "Use single price" : "Offer options"}</Button>
              </div>
              {form.packageOptions.length > 0 && <div className="mt-4 space-y-3">
                {form.packageOptions.map((option, optionIndex) => {
                  const optionSubtotal = option.lineItems.reduce((sum, item) => sum + item.total, 0);
                  const optionTotal = optionSubtotal * (1 + parseFloat(form.taxRate || "0") / 100);
                  return <div key={option.id} className="rounded-xl border border-violet-100 bg-white p-3">
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <Input value={option.name} onChange={event => setForm(p => ({ ...p, packageOptions: p.packageOptions.map(item => item.id === option.id ? { ...item, name: event.target.value } : item) }))} placeholder={`Option ${optionIndex + 1} name`} className="border-violet-200 text-[var(--foreground)]" />
                      <div className="flex items-center gap-2"><span className="text-sm font-semibold text-violet-950">${optionTotal.toFixed(2)}</span>{form.packageOptions.length > 2 && <button type="button" aria-label={`Remove ${option.name || `option ${optionIndex + 1}`}`} onClick={() => setForm(p => ({ ...p, packageOptions: p.packageOptions.filter(item => item.id !== option.id) }))} className="rounded p-1 text-violet-500 hover:bg-violet-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>}</div>
                    </div>
                    <Input value={option.description} onChange={event => setForm(p => ({ ...p, packageOptions: p.packageOptions.map(item => item.id === option.id ? { ...item, description: event.target.value } : item) }))} placeholder="What makes this option distinct? (optional)" className="mt-2 border-violet-100 text-sm text-[var(--foreground)]" /><label className="mt-2 flex items-center gap-2 text-xs font-semibold text-violet-800"><input type="checkbox" checked={option.recommended === true} onChange={event => setForm(p => ({ ...p, packageOptions: p.packageOptions.map(item => item.id === option.id ? { ...item, recommended: event.target.checked || undefined } : item).map(item => event.target.checked && item.id !== option.id ? { ...item, recommended: undefined } : item) }))} className="h-4 w-4 rounded border-violet-300 text-violet-600 focus:ring-violet-400" />Mark as recommended for the client</label>
                    {option.lineItems.map(item => <div key={item.id} className="mt-2 grid grid-cols-[minmax(0,1fr)_72px_96px_auto] items-center gap-2"><Input value={item.name} onChange={event => updatePackageLineItem(option.id, item.id, "name", event.target.value)} placeholder="Included item" className="border-violet-100 text-sm text-[var(--foreground)]" /><Input type="number" min="0" value={item.qty} onChange={event => updatePackageLineItem(option.id, item.id, "qty", Number(event.target.value) || 0)} className="border-violet-100 text-sm text-[var(--foreground)]" /><Input type="number" min="0" value={item.unitPrice} onChange={event => updatePackageLineItem(option.id, item.id, "unitPrice", Number(event.target.value) || 0)} className="border-violet-100 text-sm text-[var(--foreground)]" /><span className="text-right text-xs font-semibold text-violet-900">${item.total.toFixed(2)}</span></div>)}
                    <button type="button" onClick={() => setForm(p => ({ ...p, packageOptions: p.packageOptions.map(item => item.id === option.id ? { ...item, lineItems: [...item.lineItems, newLineItem()] } : item) }))} className="mt-2 text-xs font-semibold text-violet-700 hover:text-violet-900">+ Add package item</button>
                  </div>;
                })}
                {form.packageOptions.length < 3 && <button type="button" onClick={() => setForm(p => ({ ...p, packageOptions: [...p.packageOptions, newPackageOption(`Option ${p.packageOptions.length + 1}`)] }))} className="text-xs font-semibold text-violet-700 hover:text-violet-900">+ Add another option</button>}
              </div>}
            </section>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="proposal-valid-until" className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Valid Until</label>
                <Input id="proposal-valid-until" type="date" value={form.validUntil} onChange={e => setForm(p => ({...p, validUntil: e.target.value}))} className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)]" />
                <p className="mt-1 text-[11px] leading-4 text-[color-mix(in oklab, var(--foreground) 45%, transparent)]">Optional. When set, the secure proposal link is available through the end of this UTC date.</p>
              </div>
              <div>
                <label htmlFor="proposal-currency" className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Currency</label>
                <select id="proposal-currency" value={form.currency} onChange={e => setForm(p => ({...p, currency: e.target.value}))} className="w-full bg-[rgba(255,255,255,0.05)] border border-[color-mix(in oklab, var(--foreground) 12%, transparent)] rounded-md px-3 py-2 text-sm text-[color-mix(in oklab, var(--foreground) 90%, transparent)]">
                  {["USD","EUR","GBP","CAD","AUD"].map(c => <option key={c} value={c} className="bg-white">{c}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="proposal-notes" className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Notes / Payment Terms</label>
              <Textarea id="proposal-notes" value={form.notes} onChange={e => setForm(p => ({...p, notes: e.target.value}))} placeholder="Payment terms, additional notes..." rows={2} className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] resize-none" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} className="text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Cancel</Button>
            <Button onClick={handleSubmit} disabled={createMut.isPending || updateMut.isPending} className="bg-[#2a3e63] hover:bg-[#2a3e63] text-white font-semibold">
              {createMut.isPending || updateMut.isPending ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Saving…</> : editingId !== null ? "Save Draft" : "Create Proposal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview Dialog */}
      <Dialog open={previewId !== null} onOpenChange={v => !v && setPreviewId(null)}>
        <DialogContent className="bg-white border-[color-mix(in oklab, var(--foreground) 10%, transparent)] text-[color-mix(in oklab, var(--foreground) 95%, transparent)] max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Proposal Preview</DialogTitle></DialogHeader>
          {previewProposal && (
            <div className="space-y-4 py-2">
              <div>
                <h2 className="text-xl font-bold text-[color-mix(in oklab, var(--foreground) 95%, transparent)]">{previewProposal.title}</h2>
                <p className="text-sm text-[color-mix(in oklab, var(--foreground) 50%, transparent)] mt-1">For {previewProposal.clientName}{previewProposal.clientEmail ? ` · ${previewProposal.clientEmail}` : ""}</p>
              </div>
              {previewProposal.scope && (
                <div className="bg-white rounded-lg p-4">
                  <h3 className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 50%, transparent)] uppercase mb-2">Scope of Work</h3>
                  <p className="text-sm text-[color-mix(in oklab, var(--foreground) 80%, transparent)] whitespace-pre-wrap">{previewProposal.scope}</p>
                </div>
              )}
              <div>
                <h3 className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 50%, transparent)] uppercase mb-2">Line Items</h3>
                <div className="space-y-1">
                  {JSON.parse(previewProposal.lineItems || "[]").map((li: LineItem) => (
                    <div key={li.id} className="flex justify-between text-sm py-1 border-b border-[color-mix(in oklab, var(--foreground) 6%, transparent)]">
                      <span className="text-[color-mix(in oklab, var(--foreground) 80%, transparent)]">{li.name} {li.qty > 1 ? `× ${li.qty}` : ""}</span>
                      <span className="text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">${li.total.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between font-bold text-[color-mix(in oklab, var(--foreground) 95%, transparent)] mt-2 pt-2">
                  <span>Total</span><span className="text-[var(--brand-pine-ink)]">${parseFloat(String(previewProposal.total)).toFixed(2)}</span>
                </div>
              </div>
              {previewProposal.token && (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => { const url = `${window.location.origin}/proposal/${previewProposal.token}`; navigator.clipboard.writeText(url).then(() => toast.success("Link copied")).catch(() => toast.error("Copy failed.")); }} className="gap-2 bg-white hover:bg-[rgba(255,255,255,0.12)] text-[color-mix(in oklab, var(--foreground) 80%, transparent)]">
                    <Copy className="w-3.5 h-3.5" /> Copy Link
                  </Button>
                  <Button size="sm" onClick={() => window.open(`/proposal/${previewProposal.token}`, "_blank", "noopener")} className="gap-2 bg-white hover:bg-[rgba(255,255,255,0.12)] text-[color-mix(in oklab, var(--foreground) 80%, transparent)]">
                    <ExternalLink className="w-3.5 h-3.5" /> Open
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <Dialog open={deleteConfirm !== null} onOpenChange={v => !v && setDeleteConfirm(null)}>
        <DialogContent className="bg-white border-[color-mix(in oklab, var(--foreground) 10%, transparent)] text-[color-mix(in oklab, var(--foreground) 95%, transparent)] max-w-sm">
          <DialogHeader><DialogTitle>Delete Proposal?</DialogTitle></DialogHeader>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">This will permanently delete the proposal and its signing link.</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteConfirm(null)} className="text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Cancel</Button>
            <Button variant="destructive" onClick={() => { if (deleteConfirm !== null) { deleteMut.mutate({ id: deleteConfirm }); setDeleteConfirm(null); } }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
