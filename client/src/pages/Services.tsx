import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Package, Plus, Pencil, Trash2, DollarSign, Clock, Tag, ToggleLeft, ToggleRight,
} from "lucide-react";

type ServiceForm = {
  name: string;
  description: string;
  price: string;
  durationMinutes: string;
  category: string;
};

const EMPTY_FORM: ServiceForm = { name: "", description: "", price: "", durationMinutes: "60", category: "service" };

const CATEGORIES = ["service", "package", "retainer", "consultation", "workshop", "other"];

export default function Services() {
  const utils = trpc.useUtils();
  const { data: services = [], isLoading } = trpc.services.list.useQuery();
  const createMut = trpc.services.create.useMutation({
    onSuccess: () => { utils.services.list.invalidate(); toast.success("Service created"); setOpen(false); setForm(EMPTY_FORM); },
    onError: (e) => toast.error(e.message),
  });
  const updateMut = trpc.services.update.useMutation({
    onSuccess: () => { utils.services.list.invalidate(); toast.success("Service updated"); setOpen(false); setEditing(null); },
    onError: (e) => toast.error(e.message),
  });
  const deleteMut = trpc.services.delete.useMutation({
    onSuccess: () => { utils.services.list.invalidate(); toast.success("Service deleted"); },
    onError: (e) => toast.error(e.message),
  });
  const toggleMut = trpc.services.update.useMutation({
    onSuccess: () => utils.services.list.invalidate(),
    onError: (e) => toast.error(e.message),
  });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [form, setForm] = useState<ServiceForm>(EMPTY_FORM);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);

  function openCreate() { setEditing(null); setForm(EMPTY_FORM); setOpen(true); }
  function openEdit(s: typeof services[0]) {
    setEditing(s.id);
    setForm({ name: s.name, description: s.description ?? "", price: String(parseFloat(String(s.price))), durationMinutes: String(s.durationMinutes ?? 60), category: s.category ?? "service" });
    setOpen(true);
  }

  function handleSubmit() {
    const price = parseFloat(form.price);
    const dur = parseInt(form.durationMinutes, 10);
    if (!form.name.trim()) return toast.error("Service name is required");
    if (isNaN(price) || price < 0) return toast.error("Enter a valid price");
    if (isNaN(dur) || dur < 5 || dur > 480) return toast.error("Duration must be between 5 and 480 minutes");
    if (editing !== null) {
      updateMut.mutate({ id: editing, name: form.name, description: form.description || undefined, price, durationMinutes: dur, category: form.category });
    } else {
      createMut.mutate({ name: form.name, description: form.description || undefined, price, durationMinutes: dur, category: form.category });
    }
  }

  const activeServices = services.filter(s => s.active);
  const inactiveServices = services.filter(s => !s.active);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[color-mix(in oklab, var(--foreground) 95%, transparent)]">Service Catalog</h1>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] mt-0.5">Define your services and packages — select them instantly when creating invoices or proposals</p>
        </div>
        <Button onClick={openCreate} className="bg-[#1E6B45] hover:bg-[#175537] text-white font-semibold gap-2">
          <Plus className="w-4 h-4" /> New Service
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Total Services", value: services.length, icon: Package, color: "var(--brand-pine-ink)" },
          { label: "Active", value: activeServices.length, icon: ToggleRight, color: "#5C9275" },
          { label: "Avg Price", value: services.length ? `$${(services.reduce((s, sv) => s + parseFloat(String(sv.price)), 0) / services.length).toFixed(0)}` : "$0", icon: DollarSign, color: "var(--brand-amber-ink)" },
        ].map(stat => (
          <div key={stat.label} className="bg-white border border-[color-mix(in oklab, var(--foreground) 8%, transparent)] rounded-xl p-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: `color-mix(in oklab, ${stat.color} 20%, transparent)` }}>
              <stat.icon className="w-5 h-5" style={{ color: stat.color }} />
            </div>
            <div>
              <p className="text-xl font-bold text-[color-mix(in oklab, var(--foreground) 95%, transparent)]">{stat.value}</p>
              <p className="text-xs text-[color-mix(in oklab, var(--foreground) 50%, transparent)]">{stat.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Services Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1,2,3].map(i => <div key={i} className="h-40 rounded-xl bg-white animate-pulse" />)}
        </div>
      ) : services.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 rounded-lg bg-[rgba(30,107,69,0.12)] flex items-center justify-center mb-4">
            <Package className="w-8 h-8 text-[var(--brand-pine-ink)]" />
          </div>
          <h3 className="text-lg font-semibold text-[color-mix(in oklab, var(--foreground) 85%, transparent)] mb-2">No services yet</h3>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 45%, transparent)] mb-6 max-w-sm">Create your service catalog to quickly add line items to invoices and proposals in seconds.</p>
          <Button onClick={openCreate} className="bg-[#1E6B45] hover:bg-[#175537] text-white font-semibold gap-2">
            <Plus className="w-4 h-4" /> Create First Service
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          {activeServices.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-[color-mix(in oklab, var(--foreground) 50%, transparent)] uppercase tracking-wider mb-3">Active ({activeServices.length})</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeServices.map(s => <ServiceCard key={s.id} service={s} onEdit={openEdit} onDelete={setDeleteConfirm} onToggle={id => toggleMut.mutate({ id, active: false })} />)}
              </div>
            </div>
          )}
          {inactiveServices.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-[color-mix(in oklab, var(--foreground) 35%, transparent)] uppercase tracking-wider mb-3">Inactive ({inactiveServices.length})</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 opacity-60">
                {inactiveServices.map(s => <ServiceCard key={s.id} service={s} onEdit={openEdit} onDelete={setDeleteConfirm} onToggle={id => toggleMut.mutate({ id, active: true })} inactive />)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Dialog */}
      <Dialog open={open} onOpenChange={v => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY_FORM); } }}>
        <DialogContent className="bg-white border-[color-mix(in oklab, var(--foreground) 10%, transparent)] text-[color-mix(in oklab, var(--foreground) 95%, transparent)] max-w-md">
          <DialogHeader>
            <DialogTitle>{editing !== null ? "Edit Service" : "New Service"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Service Name *</label>
              <Input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="e.g. 1-Hour Coaching Session" className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)]" />
            </div>
            <div>
              <label className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Description</label>
              <Textarea value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="What's included in this service..." rows={3} className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)] resize-none" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Price (USD) *</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[color-mix(in oklab, var(--foreground) 40%, transparent)] text-sm">$</span>
                  <Input value={form.price} onChange={e => setForm(p => ({ ...p, price: e.target.value }))} placeholder="0.00" className="pl-7 bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)]" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Duration (min)</label>
                <Input value={form.durationMinutes} onChange={e => setForm(p => ({ ...p, durationMinutes: e.target.value }))} placeholder="60" type="number" min="0" className="bg-[rgba(255,255,255,0.05)] border-[color-mix(in oklab, var(--foreground) 12%, transparent)] text-[color-mix(in oklab, var(--foreground) 90%, transparent)]" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 60%, transparent)] mb-1.5 block">Category</label>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map(cat => (
                  <button key={cat} onClick={() => setForm(p => ({ ...p, category: cat }))}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition-all capitalize ${form.category === cat ? "bg-[#1E6B45] border-[#1E6B45] text-white" : "border-[color-mix(in oklab, var(--foreground) 15%, transparent)] text-[color-mix(in oklab, var(--foreground) 60%, transparent)] hover:border-[color-mix(in oklab, var(--foreground) 30%, transparent)]"}`}>
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} className="text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Cancel</Button>
            <Button onClick={handleSubmit} disabled={createMut.isPending || updateMut.isPending} className="bg-[#1E6B45] hover:bg-[#175537] text-white font-semibold">
              {editing !== null ? "Save Changes" : "Create Service"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <Dialog open={deleteConfirm !== null} onOpenChange={v => !v && setDeleteConfirm(null)}>
        <DialogContent className="bg-white border-[color-mix(in oklab, var(--foreground) 10%, transparent)] text-[color-mix(in oklab, var(--foreground) 95%, transparent)] max-w-sm">
          <DialogHeader><DialogTitle>Delete Service?</DialogTitle></DialogHeader>
          <p className="text-sm text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">This will permanently remove the service from your catalog. Existing invoices won't be affected.</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteConfirm(null)} className="text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Cancel</Button>
            <Button variant="destructive" onClick={() => { if (deleteConfirm !== null) { deleteMut.mutate({ id: deleteConfirm }); setDeleteConfirm(null); } }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ServiceCard({ service, onEdit, onDelete, onToggle, inactive }: {
  service: any; onEdit: (s: any) => void; onDelete: (id: number) => void; onToggle: (id: number) => void; inactive?: boolean;
}) {
  const price = parseFloat(String(service.price));
  const dur = service.durationMinutes ?? 60;
  return (
    <div className="group bg-white border border-[color-mix(in oklab, var(--foreground) 8%, transparent)] rounded-xl p-5 hover:border-[rgba(30,107,69,0.3)] hover:bg-[rgba(30,107,69,0.04)] transition-all">
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-[color-mix(in oklab, var(--foreground) 95%, transparent)] truncate">{service.name}</h3>
          <Badge variant="outline" className="mt-1 text-xs border-[color-mix(in oklab, var(--foreground) 15%, transparent)] text-[color-mix(in oklab, var(--foreground) 50%, transparent)] capitalize">{service.category}</Badge>
        </div>
        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity ml-2">
          <button type="button" aria-label={`Edit service ${service.name}`} onClick={() => onEdit(service)} className="p-1.5 rounded-lg hover:bg-white text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-[color-mix(in oklab, var(--foreground) 90%, transparent)] transition-colors"><Pencil className="w-3.5 h-3.5" /></button>
          <button type="button" aria-label={`Delete service ${service.name}`} onClick={() => onDelete(service.id)} className="p-1.5 rounded-lg hover:bg-[rgba(255,80,80,0.12)] text-[color-mix(in oklab, var(--foreground) 50%, transparent)] hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      {service.description && <p className="text-xs text-[color-mix(in oklab, var(--foreground) 45%, transparent)] mb-3 line-clamp-2">{service.description}</p>}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 text-[var(--brand-pine-ink)] font-bold text-lg"><DollarSign className="w-4 h-4" />{price.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
          {dur > 0 && <span className="flex items-center gap-1 text-xs text-[color-mix(in oklab, var(--foreground) 40%, transparent)]"><Clock className="w-3 h-3" />{dur >= 60 ? `${dur / 60}h` : `${dur}m`}</span>}
        </div>
        <button type="button" aria-label={`${inactive ? "Activate" : "Deactivate"} service ${service.name}`} onClick={() => onToggle(service.id)} className="text-xs flex items-center gap-1 text-[color-mix(in oklab, var(--foreground) 40%, transparent)] hover:text-[color-mix(in oklab, var(--foreground) 70%, transparent)] transition-colors">
          {inactive ? <ToggleLeft className="w-4 h-4" /> : <ToggleRight className="w-4 h-4 text-[var(--brand-pine-ink)]" />}
          {inactive ? "Activate" : "Active"}
        </button>
      </div>
    </div>
  );
}
