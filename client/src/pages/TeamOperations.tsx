import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { AlertTriangle, BriefcaseBusiness, CheckCircle2, Loader2, Plus, UsersRound, UserPlus, X } from "lucide-react";
import { buildOperationsExceptions } from "@shared/operationsPlanning";

const TEAM_ROLES = ["coordinator", "manager", "specialist", "technician", "contractor"] as const;
const ASSIGNMENT_ROLES = ["lead", "support", "reviewer", "coordinator"] as const;
const ASSIGNMENT_STATUSES = ["assigned", "acknowledged", "declined", "completed"] as const;

const emptyMember = { name: "", email: "", phone: "", role: "specialist" as typeof TEAM_ROLES[number], weeklyCapacityHours: "40", color: "var(--brand-amber-ink)" };
const emptyAssignment = { jobId: "", teamMemberId: "", assignmentRole: "support" as typeof ASSIGNMENT_ROLES[number], plannedHours: "", note: "" };

const titleCase = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, character => character.toUpperCase());
const hours = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10}h`;
const utcMondayDateInput = (value = new Date()) => {
  const monday = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate() - ((value.getUTCDay() + 6) % 7)));
  return monday.toISOString().slice(0, 10);
};

export default function TeamOperations() {
  const utils = trpc.useUtils();
  const [capacityWeekStart, setCapacityWeekStart] = useState(() => utcMondayDateInput());
  const capacityQueryInput = useMemo(() => ({ weekStart: `${capacityWeekStart}T00:00:00.000Z` }), [capacityWeekStart]);
  const { data: members = [], isLoading: membersLoading, isError: membersError, refetch: refetchMembers } = trpc.team.list.useQuery();
  const { data: capacity = [] } = trpc.team.capacity.useQuery(capacityQueryInput);
  const { data: assignments = [], isLoading: assignmentsLoading, isError: assignmentsError, refetch: refetchAssignments } = trpc.team.listAssignments.useQuery();
  const { data: staffAccess } = trpc.team.listStaffAccess.useQuery();
  const { data: jobs = [] } = trpc.jobs.list.useQuery();
  const { data: visits = [] } = trpc.dispatch.listVisits.useQuery();
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);
  const [assignmentDialogOpen, setAssignmentDialogOpen] = useState(false);
  const [memberForm, setMemberForm] = useState(emptyMember);
  const [assignmentForm, setAssignmentForm] = useState(emptyAssignment);

  const invalidate = () => {
    void utils.team.list.invalidate();
    void utils.team.capacity.invalidate();
    void utils.team.listAssignments.invalidate();
    void utils.jobs.get.invalidate();
  };
  const createMember = trpc.team.create.useMutation({
    onSuccess: () => { invalidate(); setMemberDialogOpen(false); setMemberForm(emptyMember); toast.success("Team member added to the operations roster."); },
    onError: error => toast.error(error.message),
  });
  const assignToJob = trpc.team.assignToJob.useMutation({
    onSuccess: () => { invalidate(); setAssignmentDialogOpen(false); setAssignmentForm(emptyAssignment); toast.success("Job assignment recorded."); },
    onError: error => toast.error(error.message),
  });
  const updateAssignment = trpc.team.updateAssignment.useMutation({ onSuccess: invalidate, onError: error => toast.error(error.message) });
  const removeAssignment = trpc.team.removeAssignment.useMutation({ onSuccess: () => { invalidate(); toast.success("Assignment removed."); }, onError: error => toast.error(error.message) });
  const updateMember = trpc.team.update.useMutation({ onSuccess: invalidate, onError: error => toast.error(error.message) });
  const createStaffInvite = trpc.team.createStaffInvite.useMutation({
    onSuccess: async (data) => {
      await navigator.clipboard?.writeText(data.accessUrl).catch(() => undefined);
      void utils.team.listStaffAccess.invalidate();
      toast.success("Private staff access link copied. Share it directly; no email was sent automatically.");
    },
    onError: error => toast.error(error.message),
  });

  const activeMembers = useMemo(() => members.filter(member => member.active), [members]);
  const activeJobs = useMemo(() => jobs.filter(job => !["completed", "cancelled"].includes(job.status)), [jobs]);
  const totalCapacity = useMemo(() => capacity.filter(member => member.active).reduce((sum, member) => sum + member.weeklyCapacityMinutes, 0), [capacity]);
  const totalPlanned = useMemo(() => capacity.filter(member => member.active).reduce((sum, member) => sum + member.plannedMinutes, 0), [capacity]);
  const operationsExceptions = useMemo(() => buildOperationsExceptions({
    capacity: capacity.map(member => ({ id: member.id, name: member.name, active: member.active, weeklyCapacityMinutes: member.weeklyCapacityMinutes, plannedMinutes: member.plannedMinutes })),
    jobs: jobs.map(job => ({ id: job.id, jobNumber: job.jobNumber, title: job.title, status: job.status })),
    assignments: assignments.map(assignment => ({ jobId: assignment.jobId, status: assignment.status })),
    visits: visits.map(visit => ({ id: visit.id, teamMemberId: visit.teamMemberId, teamMemberName: visit.teamMemberName, title: visit.title, scheduledStart: new Date(visit.scheduledStart), scheduledEnd: new Date(visit.scheduledEnd), status: visit.status, availabilityConflict: visit.availabilityConflict })),
  }), [assignments, capacity, jobs, visits]);

  const submitMember = () => {
    const weeklyCapacityHours = Number(memberForm.weeklyCapacityHours);
    if (!memberForm.name.trim()) return toast.error("Enter a team member name.");
    if (!Number.isFinite(weeklyCapacityHours) || weeklyCapacityHours < 1 || weeklyCapacityHours > 168) return toast.error("Enter a weekly capacity between 1 and 168 hours.");
    createMember.mutate({
      name: memberForm.name.trim(), email: memberForm.email.trim() || undefined, phone: memberForm.phone.trim() || undefined,
      role: memberForm.role, color: memberForm.color, weeklyCapacityMinutes: Math.round(weeklyCapacityHours * 60),
    });
  };

  const submitAssignment = () => {
    const jobId = Number(assignmentForm.jobId);
    const teamMemberId = Number(assignmentForm.teamMemberId);
    const plannedHours = assignmentForm.plannedHours.trim() ? Number(assignmentForm.plannedHours) : undefined;
    if (!jobId || !teamMemberId) return toast.error("Choose both a job and an active team member.");
    if (plannedHours !== undefined && (!Number.isFinite(plannedHours) || plannedHours < 0 || plannedHours > 168)) return toast.error("Planned time must be between 0 and 168 hours.");
    assignToJob.mutate({
      jobId, teamMemberId, assignmentRole: assignmentForm.assignmentRole,
      plannedMinutes: plannedHours === undefined ? undefined : Math.round(plannedHours * 60),
      note: assignmentForm.note.trim() || undefined,
    });
  };

  if (membersLoading) return <div className="h-[480px] rounded-lg bg-slate-100 animate-pulse" />;

  return <div className="space-y-6">
    <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-ink">Operations</p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--foreground)]">Team & Capacity</h1>
        <p className="mt-1 max-w-2xl text-sm text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">Plan the people behind the work, give every job a clear owner, and see capacity pressure before it becomes a client problem.</p>
      </div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setAssignmentDialogOpen(true)} disabled={!activeMembers.length || !activeJobs.length} className="border-[#D4922A]/40 text-[var(--brand-amber-ink)]"><BriefcaseBusiness className="mr-2 h-4 w-4" /> Assign work</Button><Button onClick={() => setMemberDialogOpen(true)} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white"><UserPlus className="mr-2 h-4 w-4" /> Add team member</Button></div>
    </header>

    {membersError && <div role="alert" className="flex flex-col gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between"><p>Could not load the team roster. Check your connection and try again.</p><Button type="button" size="sm" variant="outline" onClick={() => void refetchMembers()} className="self-start border-rose-300 bg-white text-rose-800 hover:bg-rose-100">Retry roster</Button></div>}

    <section className="grid gap-3 sm:grid-cols-3">
      <SummaryCard label="Active team" value={String(activeMembers.length)} detail="Owner-managed roster" />
      <SummaryCard label="Planned capacity" value={hours(totalPlanned)} detail={`${hours(Math.max(0, totalCapacity - totalPlanned))} remaining`} />
      <SummaryCard label="At risk" value={String(capacity.filter(member => member.active && member.overCapacity).length)} detail="Members over planned capacity" warn={capacity.some(member => member.active && member.overCapacity)} />
    </section>

    <section className={`rounded-lg border p-5 ${operationsExceptions.length ? "border-amber-200 bg-amber-50/45" : "border-emerald-200 bg-emerald-50/45"}`}><div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="flex items-center gap-2 font-bold text-[var(--foreground)]"><AlertTriangle className={`h-4 w-4 ${operationsExceptions.length ? "text-[var(--brand-amber-ink)]" : "text-emerald-600"}`} /> Operations exceptions</h2><p className="mt-1 text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Owner-facing planning signals from the current roster, assignments, service schedule, and private availability overlaps. They do not change jobs or notify clients automatically.</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${operationsExceptions.length ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"}`}>{operationsExceptions.length ? `${operationsExceptions.length} to review` : "No current exceptions"}</span></div>{operationsExceptions.length > 0 && <div className="mt-4 grid gap-2 lg:grid-cols-2">{operationsExceptions.map(exception => <article key={exception.key} className={`rounded-xl border p-3 ${exception.severity === "critical" ? "border-rose-200 bg-white" : "border-amber-200 bg-white"}`}><div className="flex gap-2"><AlertTriangle className={`mt-0.5 h-4 w-4 flex-shrink-0 ${exception.severity === "critical" ? "text-rose-600" : "text-[var(--brand-amber-ink)]"}`} /><div><h3 className="text-sm font-bold text-[var(--foreground)]">{exception.title}</h3><p className="mt-0.5 text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">{exception.detail}</p></div></div></article>)}</div>}</section>

    <section className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h2 className="font-bold text-[var(--foreground)]">Capacity board</h2><p className="mt-1 max-w-2xl text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">Planned assignment hours are compared to each owner-defined weekly capacity. Scheduled and private availability time are clipped to the selected UTC week. This is internal planning, not a payroll or time-clock record.</p></div><div className="flex flex-wrap items-end gap-2 sm:gap-3"><label className="block text-xs font-semibold text-[var(--foreground)]">Planning week (UTC)<input type="date" value={capacityWeekStart} onChange={event => setCapacityWeekStart(utcMondayDateInput(new Date(`${event.target.value}T00:00:00.000Z`)))} className="mt-1 block rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-2.5 py-1.5 text-sm font-normal text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[#D4922A]/35" /></label><div className="flex gap-1.5"><Button type="button" size="sm" variant="outline" onClick={() => setCapacityWeekStart(utcMondayDateInput())} className="min-h-9 border-[color-mix(in oklab, var(--foreground) 16%, transparent)] px-2.5 text-xs text-[var(--foreground)]">This week</Button><Button type="button" size="sm" variant="outline" onClick={() => setCapacityWeekStart(utcMondayDateInput(new Date(Date.now() + 7 * 86_400_000)))} className="min-h-9 border-[color-mix(in oklab, var(--foreground) 16%, transparent)] px-2.5 text-xs text-[var(--foreground)]">Next week</Button></div><UsersRound className="mb-1 hidden h-5 w-5 text-amber-ink sm:block" /></div></div>
      {capacity.length === 0 ? <EmptyRoster onAdd={() => setMemberDialogOpen(true)} /> : <div className="mt-5 grid gap-3 xl:grid-cols-2">{capacity.map(member => {
        const percent = Math.min(100, Math.round(member.loadRatio * 100));
        return <article key={member.id} className={`rounded-xl border p-4 ${member.active ? "border-[color-mix(in oklab, var(--foreground) 10%, transparent)]" : "border-slate-100 bg-slate-50 opacity-75"}`}>
          <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ backgroundColor: member.color }}>{member.name.split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase()}</span><div className="min-w-0"><h3 className="truncate text-sm font-bold text-[var(--foreground)]">{member.name}</h3><p className="truncate text-xs text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">{titleCase(member.role)} · {member.active ? "Active" : "Inactive"}</p></div></div><button type="button" onClick={() => updateMember.mutate({ id: member.id, active: !member.active })} disabled={updateMember.isPending && updateMember.variables?.id === member.id} aria-busy={updateMember.isPending && updateMember.variables?.id === member.id} className="min-h-9 rounded-lg border border-[color-mix(in oklab, var(--foreground) 12%, transparent)] px-2 py-1 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]/50 disabled:opacity-60" aria-label={`${member.active ? "Archive" : "Reactivate"} ${member.name}`}>{updateMember.isPending && updateMember.variables?.id === member.id ? (member.active ? "Archiving…" : "Reactivating…") : (member.active ? "Archive" : "Reactivate")}</button></div>
          <div className="mt-4 flex items-end justify-between gap-3"><div><p className={`text-lg font-bold ${member.overCapacity ? "text-rose-600" : "text-[var(--foreground)]"}`}>{hours(member.plannedMinutes)} <span className="text-xs font-medium text-[color-mix(in oklab, var(--foreground) 50%, transparent)]">planned of {hours(member.weeklyCapacityMinutes)}</span></p><p className="mt-0.5 text-xs text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">{member.overCapacity ? `${hours(member.plannedMinutes - member.weeklyCapacityMinutes)} over assignment plan` : `${hours(member.remainingMinutes)} available in assignment plan`}</p><p className={`mt-2 text-xs ${member.scheduledOverCapacity ? "font-semibold text-rose-700" : "text-[color-mix(in oklab, var(--foreground) 60%, transparent)]"}`}>{hours(member.scheduledMinutes)} scheduled in selected UTC week · {member.scheduledOverCapacity ? `${hours(member.scheduledMinutes - member.weeklyCapacityMinutes)} above defined capacity` : `${hours(member.scheduledRemainingMinutes)} remaining`}</p><p className="mt-1 text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">{hours(member.privateAvailabilityMinutes ?? 0)} blocked in private availability in selected UTC week · planning context only</p></div><span className={`rounded-full px-2 py-1 text-xs font-bold ${member.overCapacity || member.scheduledOverCapacity ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{member.overCapacity || member.scheduledOverCapacity ? "Review load" : "On track"}</span></div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${member.overCapacity ? "bg-rose-500" : "bg-[#D4922A]"}`} style={{ width: `${percent}%` }} /></div>
        </article>;
      })}</div>}
    </section>

    <section className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-bold text-[var(--foreground)]">Staff access</h2><p className="mt-1 max-w-2xl text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">Roster records remain private planning data until you create a private, seven-day access link for an active member with an email. Access is limited to that member’s assigned work; finance, private CRM fields, and dispatch notes remain unavailable.</p></div><span className="rounded-full bg-[var(--background)] px-2.5 py-1 text-xs font-bold text-[var(--foreground)]">{staffAccess?.memberships.filter(item => item.active).length ?? 0} active</span></div>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">{activeMembers.map(member => {
        const access = staffAccess?.memberships.find(item => item.teamMemberId === member.id && item.active);
        const pending = staffAccess?.invites.find(item => item.teamMemberId === member.id && !item.revoked && !item.acceptedAt && new Date(item.expiresAt) > new Date());
        return <article key={member.id} className="rounded-xl border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] p-3"><div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-[var(--foreground)]">{member.name}</h3><p className="mt-0.5 text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">{member.email || "Add an email to enable staff access"}</p></div><span className={`rounded-full px-2 py-1 text-xs font-bold ${access ? "bg-emerald-50 text-emerald-700" : pending ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{access ? "Active" : pending ? "Link pending" : "No access"}</span></div><div className="mt-3 flex justify-end"><Button type="button" size="sm" variant="outline" disabled={!member.email || Boolean(access) || createStaffInvite.isPending} aria-busy={createStaffInvite.isPending && createStaffInvite.variables?.teamMemberId === member.id} onClick={() => createStaffInvite.mutate({ teamMemberId: member.id, role: "field_member", origin: window.location.origin })} className="border-[#D4922A]/40 text-[var(--brand-amber-ink)]">{createStaffInvite.isPending && createStaffInvite.variables?.teamMemberId === member.id ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Creating link…</> : pending ? "Replace access link" : "Create private link"}</Button></div></article>;
      })}</div>
      {!activeMembers.length && <p className="mt-4 rounded-xl bg-[var(--background)] p-4 text-sm text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">Add an active roster member with an email before creating staff access.</p>}
    </section>

    <section className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-bold text-[var(--foreground)]">Job assignments</h2><p className="mt-1 text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">Each assignment is owner-controlled and logged in the job timeline. Team roster entries do not grant account access.</p></div><Button size="sm" onClick={() => setAssignmentDialogOpen(true)} disabled={!activeMembers.length || !activeJobs.length} className="bg-[#1C2333] text-white hover:bg-[#2c3d56]"><Plus className="mr-1 h-4 w-4" /> New assignment</Button></div>
      {assignmentsError ? <div role="alert" className="mt-4 flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between"><p>Could not load job assignments. Check your connection and try again.</p><Button type="button" size="sm" variant="outline" onClick={() => void refetchAssignments()} className="self-start border-rose-300 bg-white text-rose-800 hover:bg-rose-100">Retry assignments</Button></div> : assignmentsLoading ? <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-amber-ink" /> : assignments.length === 0 ? <div className="mt-4 rounded-xl bg-[var(--background)] p-6 text-center"><CheckCircle2 className="mx-auto h-6 w-6 text-amber-ink" /><p className="mt-2 text-sm font-semibold text-[var(--foreground)]">No assignments yet</p><p className="mt-1 text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">Assign an active team member to a current job to surface responsibility and planned capacity.</p></div> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b border-[color-mix(in oklab, var(--foreground) 10%, transparent)] text-xs uppercase tracking-wide text-[color-mix(in oklab, var(--foreground) 48%, transparent)]"><tr><th className="px-2 py-3">Job</th><th className="px-2 py-3">Owner</th><th className="px-2 py-3">Role</th><th className="px-2 py-3">Plan</th><th className="px-2 py-3">Status</th><th className="px-2 py-3"><span className="sr-only">Actions</span></th></tr></thead><tbody>{assignments.map(assignment => <tr key={assignment.id} className="border-b border-[color-mix(in oklab, var(--foreground) 6%, transparent)] last:border-0"><td className="px-2 py-3"><p className="font-semibold text-[var(--foreground)]">{assignment.jobTitle}</p><p className="text-xs text-[color-mix(in oklab, var(--foreground) 48%, transparent)]">{assignment.jobNumber}</p></td><td className="px-2 py-3"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: assignment.teamMemberColor }} />{assignment.teamMemberName}</span></td><td className="px-2 py-3 text-[color-mix(in oklab, var(--foreground) 68%, transparent)]">{titleCase(assignment.assignmentRole)}</td><td className="px-2 py-3 text-[color-mix(in oklab, var(--foreground) 68%, transparent)]">{assignment.plannedMinutes === null ? "Not set" : hours(assignment.plannedMinutes)}</td><td className="px-2 py-3"><select aria-label={`Set status for ${assignment.teamMemberName} on ${assignment.jobTitle}`} value={assignment.status} onChange={event => updateAssignment.mutate({ id: assignment.id, status: event.target.value as typeof ASSIGNMENT_STATUSES[number] })} className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 14.0%, transparent)] bg-white px-2 py-1 text-xs font-semibold text-[var(--foreground)]">{ASSIGNMENT_STATUSES.map(status => <option key={status} value={status}>{titleCase(status)}</option>)}</select></td><td className="px-2 py-3 text-right"><button type="button" onClick={() => removeAssignment.mutate({ id: assignment.id })} className="rounded-md p-2 text-rose-600 hover:bg-rose-50" aria-label={`Remove ${assignment.teamMemberName} from ${assignment.jobTitle}`}><X className="h-4 w-4" /></button></td></tr>)}</tbody></table></div>}
    </section>

    <Dialog open={memberDialogOpen} onOpenChange={open => { setMemberDialogOpen(open); if (!open) setMemberForm(emptyMember); }}><DialogContent className="max-w-lg bg-white"><DialogHeader><DialogTitle className="text-[var(--foreground)]">Add team member</DialogTitle></DialogHeader><div className="space-y-4 py-2"><Field label="Name" value={memberForm.name} onChange={value => setMemberForm(form => ({ ...form, name: value }))} placeholder="e.g. Morgan Lee" /><div className="grid gap-3 sm:grid-cols-2"><Field label="Email (optional)" value={memberForm.email} onChange={value => setMemberForm(form => ({ ...form, email: value }))} type="email" placeholder="morgan@example.com" /><Field label="Phone (optional)" value={memberForm.phone} onChange={value => setMemberForm(form => ({ ...form, phone: value }))} placeholder="555-555-5555" /></div><div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold text-[var(--foreground)]">Operational role<select value={memberForm.role} onChange={event => setMemberForm(form => ({ ...form, role: event.target.value as typeof TEAM_ROLES[number] }))} className="mt-1.5 w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal">{TEAM_ROLES.map(role => <option key={role} value={role}>{titleCase(role)}</option>)}</select></label><Field label="Weekly capacity (hours)" value={memberForm.weeklyCapacityHours} onChange={value => setMemberForm(form => ({ ...form, weeklyCapacityHours: value }))} type="number" placeholder="40" /></div><label className="block text-sm font-semibold text-[var(--foreground)]">Roster color<input aria-label="Roster color" type="color" value={memberForm.color} onChange={event => setMemberForm(form => ({ ...form, color: event.target.value }))} className="mt-1.5 block h-10 w-full cursor-pointer rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white p-1" /></label><p className="rounded-lg bg-[var(--background)] p-3 text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">This creates an internal planning record only. It does not create a user login or grant workspace access.</p></div><DialogFooter><Button variant="outline" onClick={() => setMemberDialogOpen(false)}>Cancel</Button><Button onClick={submitMember} disabled={createMember.isPending} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">{createMember.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add to roster"}</Button></DialogFooter></DialogContent></Dialog>

    <Dialog open={assignmentDialogOpen} onOpenChange={open => { setAssignmentDialogOpen(open); if (!open) setAssignmentForm(emptyAssignment); }}><DialogContent className="max-w-lg bg-white"><DialogHeader><DialogTitle className="text-[var(--foreground)]">Assign work</DialogTitle></DialogHeader><div className="space-y-4 py-2"><label className="block text-sm font-semibold text-[var(--foreground)]">Job<select value={assignmentForm.jobId} onChange={event => setAssignmentForm(form => ({ ...form, jobId: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal"><option value="">Choose a current job…</option>{activeJobs.map(job => <option key={job.id} value={job.id}>{job.jobNumber} · {job.title}</option>)}</select></label><label className="block text-sm font-semibold text-[var(--foreground)]">Team member<select value={assignmentForm.teamMemberId} onChange={event => setAssignmentForm(form => ({ ...form, teamMemberId: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal"><option value="">Choose an active member…</option>{activeMembers.map(member => <option key={member.id} value={member.id}>{member.name} · {titleCase(member.role)}</option>)}</select></label><div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold text-[var(--foreground)]">Assignment role<select value={assignmentForm.assignmentRole} onChange={event => setAssignmentForm(form => ({ ...form, assignmentRole: event.target.value as typeof ASSIGNMENT_ROLES[number] }))} className="mt-1.5 w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal">{ASSIGNMENT_ROLES.map(role => <option key={role} value={role}>{titleCase(role)}</option>)}</select></label><Field label="Planned hours (optional)" value={assignmentForm.plannedHours} onChange={value => setAssignmentForm(form => ({ ...form, plannedHours: value }))} type="number" placeholder="8" /></div><Field label="Internal planning note (optional)" value={assignmentForm.note} onChange={value => setAssignmentForm(form => ({ ...form, note: value }))} placeholder="Scope, handoff, or dependency" /><p className="rounded-lg bg-[var(--background)] p-3 text-xs text-[color-mix(in oklab, var(--foreground) 60%, transparent)]">The owner retains control. Assignment state is recorded internally and added to the job’s operational timeline.</p></div><DialogFooter><Button variant="outline" onClick={() => setAssignmentDialogOpen(false)}>Cancel</Button><Button onClick={submitAssignment} disabled={assignToJob.isPending} className="bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">{assignToJob.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Assign work"}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}

function SummaryCard({ label, value, detail, warn = false }: { label: string; value: string; detail: string; warn?: boolean }) {
  return <div className="rounded-lg border border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wide text-[color-mix(in oklab, var(--foreground) 48%, transparent)]">{label}</p><p className={`mt-2 text-2xl font-bold ${warn ? "text-rose-600" : "text-[var(--foreground)]"}`}>{value}</p><p className="mt-1 text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">{detail}</p></div>;
}

function EmptyRoster({ onAdd }: { onAdd: () => void }) {
  return <div className="mt-5 rounded-xl bg-[var(--background)] px-5 py-10 text-center"><UsersRound className="mx-auto h-8 w-8 text-amber-ink" /><h3 className="mt-3 text-sm font-bold text-[var(--foreground)]">Build an operations roster</h3><p className="mx-auto mt-1 max-w-md text-xs text-[color-mix(in oklab, var(--foreground) 56.0%, transparent)]">Add the people who coordinate, manage, review, or deliver the work. Capacity stays private to the owner’s workspace.</p><Button size="sm" onClick={onAdd} className="mt-4 bg-[#1C2333] text-white hover:bg-[#2c3d56]"><Plus className="mr-1 h-4 w-4" /> Add team member</Button></div>;
}

function Field({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; type?: "text" | "email" | "number" }) {
  return <label className="block text-sm font-semibold text-[var(--foreground)]">{label}<input type={type === "number" ? "text" : type} inputMode={type === "number" ? "decimal" : undefined} value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} className="mt-1.5 block w-full rounded-lg border border-[color-mix(in oklab, var(--foreground) 16%, transparent)] bg-white px-3 py-2 text-sm font-normal text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[#D4922A]/35" /></label>;
}
