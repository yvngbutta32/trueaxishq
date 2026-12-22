import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleAlert, Download, FileUp, HardDriveDownload, Loader2, RefreshCw, Sparkles, Trash2, Users, Wrench } from "lucide-react";
import { trpc } from "@/lib/trpc";

/* Data import wizard — the switching moat. Guides a business owner from a
 * competitor CSV export to imported TrueAxis records in one sitting, with a
 * mandatory dry-run before anything is written. */

type Step = "target" | "paste" | "review" | "results";

interface WorkspaceExport {
  generatedAt: string | Date;
  rowCap: number;
  owner: Record<string, unknown> | null;
  tables: Record<string, { rows: Record<string, unknown>[]; truncated: boolean }>;
}
const STEP_ORDER: [Step, string][] = [
  ["target", "What to import"],
  ["paste", "Add your file"],
  ["review", "Check the mapping"],
  ["results", "Done"],
];
type Target = "clients" | "services";
type DuplicateMode = "skip" | "update" | "create";

interface PreviewData {
  source: string; sourceLabel: string;
  headers: string[];
  mapping: Record<string, number>;
  totalRows: number; validRows: number; issueCount: number;
  issues: { row: number; errors: string[] }[];
  duplicateCount: number;
  duplicates: { row: number; existingName: string; matchedOn: string }[];
  sample: Record<string, string | null>[];
}

interface CommitResult {
  created: number; updated: number; skipped: number;
  failedCount: number; failed: { row: number; errors: string[] }[];
  skippedReasons: { duplicate: number; emailConflict: number; nothingToUpdate: number };
}

const CLIENT_FIELDS: { key: string; label: string; hint?: string }[] = [
  { key: "name", label: "Full name", hint: "or use First/Last below" },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "company", label: "Company" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone", hint: "main number" },
  { key: "phoneAlt", label: "Second phone", hint: "mobile/cell fallback" },
  { key: "service", label: "Service type" },
  { key: "notes", label: "Notes" },
];

const SERVICE_FIELDS: { key: string; label: string; hint?: string }[] = [
  { key: "name", label: "Service name" },
  { key: "description", label: "Description" },
  { key: "price", label: "Price" },
  { key: "unit", label: "Unit", hint: "job, hour, sq ft…" },
  { key: "category", label: "Category" },
];

const downloadTemplate = (target: Target) => {
  const header = target === "clients" ? "Name,Email,Phone,Service,Notes" : "Service Name,Description,Price,Unit,Category";
  const example = target === "clients" ? "Jane Ortiz,jane@example.com,(512) 555-0100,Mowing,Referral" : "Weekly Mow,Front and back,45,job,Lawn";
  const blob = new Blob([`${header}\n${example}\n`], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `trueaxis-${target}-template.csv`; a.click();
  URL.revokeObjectURL(url);
};

export default function ImportPanel() {
  const [lastExport, setLastExport] = useState<WorkspaceExport | null>(null);
  const exportQuery = trpc.migration.exportAll.useQuery(undefined, {
    enabled: false, // export only on explicit click — it can be a heavy query
    staleTime: 0, gcTime: 0,
  });
  const exporting = exportQuery.isFetching;
  const exportError = exportQuery.error;

  // When an explicit fetch succeeds, save it and stream it out as a file download.
  useEffect(() => {
    const data = exportQuery.data;
    if (!data || exportQuery.isFetching) return;
    setLastExport(data);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trueaxishq-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [exportQuery.data, exportQuery.isFetching]);

  const [step, setStep] = useState<Step>("target");
  const trpcUtils = trpc.useUtils();

  // Sample-data explorer: one click in, one click out — never touches real rows.
  const demoStatus = trpc.onboarding.demoStatus.useQuery(undefined, { refetchOnMount: "always" });
  const [demoError, setDemoError] = useState<string | null>(null);

  // Sample data changes client/invoice/job lists everywhere, so both actions
  // invalidate the queries the dashboards read.
  const seedDemo = trpc.onboarding.seedDemoData.useMutation({
    onMutate: () => setDemoError(null),
    onSuccess: async () => { await trpcUtils.invalidate(); },
    onError: (err) => setDemoError(err.message),
  });
  const clearDemo = trpc.onboarding.clearDemoData.useMutation({
    onMutate: () => setDemoError(null),
    onSuccess: async () => { await trpcUtils.invalidate(); },
    onError: (err) => setDemoError(err.message),
  });
  const [target, setTarget] = useState<Target>("clients");
  const [csvText, setCsvText] = useState("");
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<DuplicateMode>("skip");
  const [result, setResult] = useState<CommitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const previewMutation = trpc.migration.preview.useMutation({
    onSuccess: data => { setPreview(data as unknown as PreviewData); setMapping(data.mapping); setStep("review"); setError(null); },
    onError: err => setError(err.message),
  });
  const commitMutation = trpc.migration.commit.useMutation({
    onSuccess: data => { setResult(data as unknown as CommitResult); setStep("results"); setError(null); },
    onError: err => setError(err.message),
  });

  const readFile = (file: File) => {
    if (file.size > 2_000_000) { setError("That file is larger than the 2 MB import limit. Split it and import in parts."); return; }
    const reader = new FileReader();
    reader.onload = () => { setCsvText(String(reader.result ?? "")); setError(null); };
    reader.readAsText(file);
  };

  const reset = () => {
    setStep("target"); setCsvText(""); setPreview(null); setResult(null); setMapping({});
  };

  const fields = target === "clients" ? CLIENT_FIELDS : SERVICE_FIELDS;
  const csvLineCount = useMemo(() => csvText.split(/\r?\n/).filter(line => line.trim().length > 0).length, [csvText]);
  const duplicateOptions: [DuplicateMode, string][] = target === "clients"
    ? [["skip", "Skip them (keep my existing client)"], ["update", "Fill in missing details on my existing client"], ["create", "Import phone-only matches as new clients"]]
    : [["skip", "Skip them (keep my existing service)"], ["update", "Update price and details on my existing service"], ["create", "Import everything as new services"]];

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <header className="rounded-xl bg-[#1C2333] p-6 text-white sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#f5c36d]">Switch to TrueAxis HQ</p>
        <h1 className="mt-2 text-3xl font-bold">Bring your data with you</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/70">
          Export your client list or price book from your current system as CSV, and this wizard maps and checks it with you
          before anything is saved. Nothing is written until you approve the preview.
        </p>
      </header>

      {/* Step indicator */}
      <ol className="flex flex-wrap gap-2 text-xs font-semibold">
        {STEP_ORDER.map(([id, label], i) => {
          const stepIndex = STEP_ORDER.findIndex(([id2]) => id2 === step);
          const reached = i <= stepIndex;
          const active = step === id;
          return (
            <li key={id} aria-current={active ? "step" : undefined} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 ${active ? "bg-[#D4922A] text-[#221205]" : reached ? "bg-[var(--muted)] text-[var(--foreground)]" : "bg-slate-100 text-slate-400"}`}>
              <span className={active ? "" : reached ? "text-amber-ink" : ""}>{i + 1}.</span> {label}
            </li>
          );
        })}
      </ol>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {step === "target" && (
        <section className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <button type="button" onClick={() => { setTarget("clients"); setStep("paste"); }}
              className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5 text-left transition hover:border-[#D4922A]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
              <Users className="h-6 w-6 text-amber-ink" />
              <h2 className="mt-3 font-bold text-[var(--foreground)]">Client list</h2>
              <p className="mt-1 text-sm text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Names, emails, phones, service types, and notes. Duplicates against your existing clients are detected before anything is saved.</p>
            </button>
            <button type="button" onClick={() => { setTarget("services"); setStep("paste"); }}
              className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5 text-left transition hover:border-[#D4922A]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
              <Wrench className="h-6 w-6 text-amber-ink" />
              <h2 className="mt-3 font-bold text-[var(--foreground)]">Price book services</h2>
              <p className="mt-1 text-sm text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Service names, prices, units, and categories — ready for proposals and invoices.</p>
            </button>
          </div>
          <div className="rounded-lg border border-[#D4922A]/25 bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] p-5">
            <h3 className="text-sm font-bold text-[var(--foreground)]">Where do I get a CSV?</h3>
            <p className="mt-1 text-sm leading-relaxed text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">
              Jobber, Housecall Pro, ServiceTitan, ServiceM8, and Buildertrend can all export client data as CSV from their
              reports or contacts screens. The wizard recognizes their standard headers automatically — and you can adjust
              any mapping by hand. We never ask for your old system's password.
            </p>
          </div>
        </section>
      )}

      {step === "paste" && (
        <section className="space-y-4">
          <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-bold text-[var(--foreground)]">{target === "clients" ? "Client list" : "Price book"} CSV</h2>
              <button type="button" onClick={() => downloadTemplate(target)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[color-mix(in oklab, var(--foreground) 14.0%, transparent)] px-3 py-1.5 text-xs font-bold text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
                <Download className="h-3.5 w-3.5" /> Download a blank template
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[auto_1fr]">
              <div>
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) readFile(f); }} />
                <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-dashed border-[color-mix(in oklab, var(--foreground) 20%, transparent)] px-5 py-4 text-sm font-bold text-[var(--foreground)] hover:border-[#D4922A]/60 hover:bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
                  <FileUp className="h-5 w-5 text-amber-ink" /> Choose CSV file
                </button>
              </div>
              <div className="text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">
                Or paste the CSV text below. Up to 10,000 rows per import — for larger books, split the file and run it again.
                <textarea
                  value={csvText}
                  onChange={e => setCsvText(e.target.value)}
                  placeholder={"Name,Email,Phone\nJane Ortiz,jane@example.com,(512) 555-0100"}
                  rows={6}
                  className="mt-2 w-full rounded-xl border border-[color-mix(in oklab, var(--foreground) 14.0%, transparent)] p-3 font-mono text-xs"
                  aria-label="CSV text"
                />
                <p className="mt-1.5 text-[11px] text-[color-mix(in oklab, var(--foreground) 60%, transparent)]" aria-live="polite">
                  {csvLineCount === 0 ? "No rows yet." : csvLineCount === 1 ? "1 row detected — add at least one data row under the header row." : `${csvLineCount - 1} data row${csvLineCount - 1 === 1 ? "" : "s"} detected. The first row is treated as column headers.`}
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setStep("target")} className="min-h-11 rounded-lg px-4 py-2 text-sm font-bold text-[var(--muted-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">Back</button>
              <button
                disabled={csvText.trim().length < 10 || previewMutation.isPending}
                onClick={() => previewMutation.mutate({ csv: csvText, target })}
                className="gradient-amber inline-flex min-h-11 items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-[#221205] hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
                {previewMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                {previewMutation.isPending ? "Checking…" : "Preview the import"}
              </button>
            </div>
          </div>
        </section>
      )}

      {step === "review" && preview && (
        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">Source detected</p>
              <p className="mt-1 text-lg font-bold text-[var(--foreground)]">{preview.sourceLabel}</p>
            </div>
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">Ready to import</p>
              <p className="mt-1 text-lg font-bold text-emerald-700">{preview.validRows} of {preview.totalRows} rows</p>
            </div>
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">Needs attention</p>
              <p className="mt-1 text-lg font-bold text-[var(--foreground)]">{preview.issueCount + preview.duplicateCount} rows</p>
            </div>
          </div>

          <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
            <h2 className="font-bold text-[var(--foreground)]">Column mapping</h2>
            <p className="mt-1 text-sm text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">We auto-detected this from your headers. Change any mapping — the preview updates when you re-check.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {fields.map(field => (
                <label key={field.key} className="text-xs font-bold text-[var(--foreground)]">
                  {field.label}{field.hint ? <span className="ml-1 font-normal text-[color-mix(in oklab, var(--foreground) 50%, transparent)]">({field.hint})</span> : null}
                  <select
                    value={mapping[field.key] ?? ""}
                    onChange={e => { const next = { ...mapping }; if (e.target.value === "") delete next[field.key]; else next[field.key] = Number(e.target.value); setMapping(next); }}
                    className="mt-1 w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 14.0%, transparent)] bg-white p-2 text-xs font-normal">
                    <option value="">— Not mapped —</option>
                    {preview.headers.map((h, i) => <option key={i} value={i}>{h || `(column ${i + 1})`}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setStep("paste")} className="min-h-11 rounded-lg px-4 py-2 text-sm font-bold text-[var(--muted-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">Back</button>
              <button
                disabled={previewMutation.isPending}
                onClick={() => previewMutation.mutate({ csv: csvText, target, mapping })}
                className="inline-flex items-center gap-2 rounded-xl border border-[#D4922A]/40 px-4 py-2 text-sm font-bold text-[var(--brand-amber-ink)] hover:bg-[#D4922A]/10">
                <RefreshCw className={`h-4 w-4 ${previewMutation.isPending ? "animate-spin" : ""}`} /> Re-check with this mapping
              </button>
            </div>
          </div>

          {preview.sample.length > 0 && (
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
              <h2 className="font-bold text-[var(--foreground)]">First rows, as they will be imported</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                      {Object.keys(preview.sample[0]).map(key => <th key={key} className="py-2 pr-4 font-bold">{key}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sample.map((row, i) => (
                      <tr key={i} className="border-b last:border-0">
                        {Object.values(row).map((value, j) => <td key={j} className="py-2 pr-4 text-[color-mix(in oklab, var(--foreground) 78%, transparent)]">{String(value ?? "—")}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {preview.duplicates.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-5">
              <h2 className="flex items-center gap-2 font-bold text-[var(--foreground)]"><AlertTriangle className="h-4 w-4 text-amber-600" /> {preview.duplicateCount} row{preview.duplicateCount === 1 ? "" : "s"} match clients you already have</h2>
              <ul className="mt-2 space-y-1 text-sm text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">
                {preview.duplicates.slice(0, 5).map(d => <li key={d.row}>Row {d.row} → already have <strong>{d.existingName}</strong> (same {d.matchedOn})</li>)}
                {preview.duplicateCount > 5 && <li>…and {preview.duplicateCount - 5} more</li>}
              </ul>
              <fieldset className="mt-3">
                <legend className="text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">For those matches:</legend>
                <div className="mt-2 flex flex-wrap gap-4 text-sm">
                  {duplicateOptions.map(([mode, label]) => (
                    <label key={mode} className="inline-flex items-center gap-1.5">
                      <input type="radio" name="duplicateMode" checked={duplicateMode === mode} onChange={() => setDuplicateMode(mode)} className="accent-[#D4922A]" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          )}

          {preview.issues.length > 0 && (
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
              <h2 className="font-bold text-[var(--foreground)]">{preview.issueCount} row{preview.issueCount === 1 ? "" : "s"} can't be imported</h2>
              <ul className="mt-2 space-y-1 text-sm text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">
                {preview.issues.slice(0, 6).map(issue => <li key={issue.row}>Row {issue.row}: {issue.errors.join(" ")}</li>)}
                {preview.issueCount > 6 && <li>…and {preview.issueCount - 6} more — they'll be skipped, not imported</li>}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-2">
                          <button type="button" onClick={reset} className="min-h-11 rounded-lg px-4 py-2 text-sm font-bold text-[var(--muted-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">Start over</button>
            <button
              disabled={preview.validRows === 0 || commitMutation.isPending}
              onClick={() => commitMutation.mutate({ csv: csvText, target, mapping, duplicateMode })}
              className="gradient-amber inline-flex min-h-11 items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-[#221205] hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
              {commitMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {commitMutation.isPending ? "Importing…" : `Import ${preview.validRows} row${preview.validRows === 1 ? "" : "s"}`}
            </button>
          </div>
        </section>
      )}

      {step === "results" && result && (
        <section className="space-y-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
            <h2 className="mt-2 text-xl font-bold text-[var(--foreground)]">Import complete</h2>
            <p className="mt-1 text-sm text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">Every change is recorded in your audit log under “import”.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4"><p className="ledger-label text-xs text-[var(--muted-foreground)]">Created</p><p className="ledger-num mt-1 text-2xl font-bold text-emerald-700">{result.created}</p></div>
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4"><p className="ledger-label text-xs text-[var(--muted-foreground)]">Updated</p><p className="ledger-num mt-1 text-2xl font-bold text-[var(--foreground)]">{result.updated}</p></div>
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4"><p className="ledger-label text-xs text-[var(--muted-foreground)]">Skipped</p><p className="ledger-num mt-1 text-2xl font-bold text-[var(--foreground)]">{result.skipped}</p></div>
          </div>
          {(result.skippedReasons.duplicate > 0 || result.skippedReasons.emailConflict > 0) && (
            <p className="text-center text-xs text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">
              Skipped because: {result.skippedReasons.duplicate} duplicate{result.skippedReasons.duplicate === 1 ? "" : "s"}
              {result.skippedReasons.emailConflict > 0 ? `, ${result.skippedReasons.emailConflict} email already in use` : ""}
              {result.skippedReasons.nothingToUpdate > 0 ? `, ${result.skippedReasons.nothingToUpdate} with nothing new to add` : ""}.
            </p>
          )}
          {result.failedCount > 0 && (
            <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
              <h3 className="font-bold text-[var(--foreground)]">{result.failedCount} row{result.failedCount === 1 ? "" : "s"} couldn't be imported</h3>
              <ul className="mt-2 space-y-1 text-sm text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">
                {result.failed.slice(0, 8).map(issue => <li key={issue.row}>Row {issue.row}: {issue.errors.join(" ")}</li>)}
                {result.failedCount > 8 && <li>…and {result.failedCount - 8} more</li>}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <button onClick={reset} className="inline-flex items-center gap-2 rounded-xl border border-[#D4922A]/40 px-4 py-2 text-sm font-bold text-[var(--brand-amber-ink)] hover:bg-[#D4922A]/10"><RefreshCw className="h-4 w-4" /> Import another file</button>
          </div>
        </section>
      )}

      <section aria-labelledby="demo-heading" className="mt-10 rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-[var(--muted)] p-5">
        <h3 id="demo-heading" className="flex items-center gap-2 font-bold text-[var(--foreground)]"><Sparkles className="h-4 w-4" /> Try it with sample data</h3>
        <p className="mt-1 text-sm text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">
          Not ready to import your real list? Seed four sample clients with jobs, bookings, and invoices to explore every dashboard with realistic data.
          Each sample record is clearly marked “Sample — ” and removable with one click — your real records are never touched, and sample data never counts toward your first-hour setup progress.
        </p>
        {demoStatus.data?.seeded ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">Sample data loaded</span>
            <button
              type="button"
              disabled={seedDemo.isPending || clearDemo.isPending}
              onClick={() => clearDemo.mutate()}
              className="inline-flex items-center gap-2 rounded-xl border border-[#B42318]/40 px-4 py-2 text-sm font-bold text-[var(--brand-brick-ink)] hover:bg-[#B42318]/10 disabled:opacity-60"
            >
              {clearDemo.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {clearDemo.isPending ? "Removing…" : "Remove all sample data"}
            </button>
          </div>
        ) : (
          <div className="mt-4">
            <button
              type="button"
              disabled={seedDemo.isPending || clearDemo.isPending}
              onClick={() => seedDemo.mutate()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#175537] px-4 py-2 text-sm font-bold text-white hover:bg-[#13442d] disabled:opacity-60"
            >
              {seedDemo.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {seedDemo.isPending ? "Adding sample data…" : "Add sample data"}
            </button>
          </div>
        )}
        {demoError && <p className="mt-2 text-sm font-bold text-[var(--brand-brick-ink)]">{demoError}</p>}
      </section>

      <section aria-labelledby="export-heading" className="mt-10 rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-[var(--muted)] p-5">
        <h3 id="export-heading" className="flex items-center gap-2 font-bold text-[var(--foreground)]"><HardDriveDownload className="h-4 w-4" /> Export all your data</h3>
        <p className="mt-1 text-sm text-[color-mix(in oklab, var(--foreground) 70%, transparent)]">
          Download your entire workspace — clients, jobs, invoices, proposals, photos metadata, team, inventory and more — as one JSON backup file.
          Importing here is always matched by an honest exit: your data belongs to you, and credentials (passwords, tokens, API keys) are never included in any export.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={exporting}
            onClick={() => exportQuery.refetch()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#175537] px-4 py-2 text-sm font-bold text-white hover:bg-[#13442d] disabled:opacity-60"
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <HardDriveDownload className="h-4 w-4" />}
            {exporting ? "Preparing backup…" : "Download full backup (JSON)"}
          </button>
          {exportError && <p className="text-sm font-bold text-[var(--brand-brick-ink)]">Couldn't prepare the export: {exportError.message}</p>}
          {lastExport && <p className="text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">Backup ready — download should have started.</p>}
        </div>
        {lastExport && (
          <p className="mt-2 text-xs text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">
            Generated {new Date(lastExport.generatedAt as string | Date).toLocaleString()}.
            {Object.values(lastExport.tables).some(t => t.truncated) && " Some very large tables were capped at " + lastExport.rowCap + " rows each (flagged truncated in the file)."}
          </p>
        )}
      </section>
    </div>
  );
}
