import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { AlertCircle, Calendar, DollarSign, RefreshCw, TrendingUp, Users } from "lucide-react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from "recharts";
import { formatCurrency, Skeleton } from "./shared";

// ─── Analytics Panel ──────────────────────────────────────────────────────────
function AnalyticsPanel() {
  const { data: analytics, isLoading, isError, refetch, isFetching } = trpc.analytics.overview.useQuery(undefined, { retry: 2 });

  // Strip recharts' unnamed role="img"/tabindex from decorative pie sectors: the
  // chart echoes the legend and the sr-only data list, so it must not be a tab
  // stop nor an unnamed image in the accessibility tree. Declared here, above the
  // loading early-return, so hook order is stable across renders.
  const pieChartRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = pieChartRef.current;
    if (!root) return;
    const clean = () => {
      root.querySelectorAll("[tabindex]").forEach((el) => el.removeAttribute("tabindex"));
      root.querySelectorAll('.recharts-sector[role="img"]').forEach((el) => {
        el.removeAttribute("role");
        el.setAttribute("aria-hidden", "true");
      });
    };
    clean();
    // ResponsiveContainer builds the sectors after it measures, so keep watching
    // until the chart settles rather than assuming one pass is enough.
    const observer = new MutationObserver(clean);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
    // Re-runs when data arrives: the first render is the loading skeleton, so the
    // chart node does not exist yet and an empty dep list would never retry.
  }, [analytics]);

  if (isLoading) return (
    <div className="space-y-5">
      <Skeleton className="h-8 w-40" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
      <div className="grid lg:grid-cols-2 gap-6">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-64" />)}</div>
    </div>
  );

  if (isError) return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-[var(--foreground)]">Analytics</h2>
        <p className="text-sm text-[var(--muted-foreground)]">Your business performance at a glance</p>
      </div>
      <div className="rounded-xl border border-red-200 bg-red-50/60 p-6 text-center" role="alert">
        <AlertCircle className="mx-auto mb-3 h-8 w-8 text-red-600" aria-hidden="true" />
        <p className="font-semibold text-red-800">Could not load analytics</p>
        <p className="mt-1 text-sm text-red-700/80">Check your connection and try again.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching} className="mt-4 gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> {isFetching ? "Retrying…" : "Try again"}
        </Button>
      </div>
    </div>
  );

  const activeClients = analytics?.activeClients || 0;
  const totalClients = analytics?.totalClients || 0;

  const stats = [
    { label: "Total Revenue", value: formatCurrency(analytics?.totalRevenue || 0), icon: DollarSign, color: "#7A5210" },
    { label: "Active Clients", value: String(activeClients), icon: Users, color: "#1B2D4F" },
    { label: "Sessions Booked", value: String(analytics?.completedSessions || 0), icon: Calendar, color: "#1E6B45" },
    { label: "Active Client Share", value: totalClients ? `${Math.round((activeClients / totalClients) * 100)}%` : "0%", icon: TrendingUp, color: "#C0392B" },
  ];

  // Only two client counts are returned by the overview query, so the breakdown
  // shows Active versus every other client (prospect or inactive) — no duplicate slice.
  const pieData = [
    { name: "Active clients", value: activeClients, color: "var(--brand-amber-ink)" },
    { name: "Prospects and inactive", value: Math.max(totalClients - activeClients, 0), color: "var(--brand-navy-ink)" },
  ].filter(d => d.value > 0);

  const topServices = analytics?.topServices || [];
  const topServiceMax = Math.max(topServices[0]?.revenue ?? 0, 1);
  const topLtvMax = Math.max(analytics?.clientLTV?.[0]?.ltv ?? 0, 1);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-extrabold text-[var(--foreground)]">Analytics</h2>
        <p className="text-sm text-[var(--muted-foreground)]">Your business performance at a glance</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map(s => (
          <div key={s.label} className="bg-white rounded-xl p-4 border border-[var(--border)]">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white mb-3" style={{ backgroundColor: s.color }}>
              <s.icon className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="ledger-num text-xl font-extrabold text-[var(--foreground)]">{s.value}</p>
            <p className="ledger-label text-xs text-[var(--muted-foreground)] mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl p-5 border border-[var(--border)]">
          <h3 className="font-bold text-[var(--foreground)] text-sm mb-4">Revenue Trend</h3>
          {analytics?.monthlyRevenue?.some(d => d.revenue > 0) ? (
            <>
              <ul className="sr-only">
                {analytics.monthlyRevenue.map((d: { month: string; revenue: number }) => <li key={d.month}>{d.month}: {formatCurrency(d.revenue)}</li>)}
              </ul>
              <div aria-hidden="true">
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={analytics.monthlyRevenue}>
                    <defs>
                      <linearGradient id="amberGrad3" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#D4922A" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#D4922A" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.08)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
                    <Tooltip contentStyle={{ background: "var(--card)", color: "var(--foreground)", borderRadius: "12px", border: "1px solid var(--border)", boxShadow: "0 4px 20px rgba(0,0,0,0.1)", fontSize: "12px" }} formatter={(v: number) => [formatCurrency(v), "Revenue"]} />
                    <Area type="monotone" dataKey="revenue" stroke="#D4922A" strokeWidth={2.5} fill="url(#amberGrad3)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </>
          ) : (
            <div className="h-48 flex flex-col items-center justify-center text-[var(--muted-foreground)]">
              <DollarSign className="w-8 h-8 mb-2 opacity-30" aria-hidden="true" />
              <p className="text-sm text-center">Revenue data will appear once you create and mark invoices as paid.</p>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl p-5 border border-[var(--border)]">
          <h3 className="font-bold text-[var(--foreground)] text-sm mb-4">Client Breakdown</h3>
          {pieData.length > 0 ? (
            <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
              <div className="w-36 h-36 flex-shrink-0 mx-auto sm:mx-0">
                <ul className="sr-only">
                  {pieData.map((d: { name: string; value: number }) => <li key={d.name}>{d.name}: {d.value}</li>)}
                </ul>
                <div aria-hidden="true" ref={pieChartRef} className="w-full h-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={pieData} cx="50%" cy="50%" innerRadius={40} outerRadius={65} paddingAngle={3} dataKey="value">
                        {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="space-y-2 flex-1 min-w-0">
                {pieData.map(d => (
                  <div key={d.name} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: d.color }} aria-hidden="true" />
                    <span className="text-sm text-[var(--muted-foreground)] truncate">{d.name}</span>
                    <span className="text-sm font-bold text-[var(--foreground)] ml-auto pl-2 flex-shrink-0">{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-36 flex flex-col items-center justify-center text-[var(--muted-foreground)]">
              <Users className="w-8 h-8 mb-2 opacity-30" aria-hidden="true" />
              <p className="text-sm">Add clients to see breakdown.</p>
            </div>
          )}
        </div>

        {topServices.length > 0 && (
          <div className="bg-white rounded-xl p-5 border border-[var(--border)] lg:col-span-2">
            <h3 className="font-bold text-[var(--foreground)] text-sm mb-4">Top Services by Revenue</h3>
            <div className="space-y-3">
              {topServices.slice(0, 5).map((s: { name: string; revenue: number }, i: number) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="text-xs text-[var(--muted-foreground)] w-4">{i + 1}</span>
                  <div className="flex-1">
                    <div className="flex justify-between mb-1">
                      <span className="text-sm font-medium text-[var(--foreground)]">{s.name}</span>
                      <span className="text-sm font-bold text-amber-ink">{formatCurrency(s.revenue)}</span>
                    </div>
                    <div className="h-1.5 bg-[var(--muted)] rounded-full overflow-hidden">
                      <div className="h-full bg-[#D4922A] rounded-full" style={{ width: `${Math.min((s.revenue / topServiceMax) * 100, 100)}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Revenue Forecast */}
        {analytics?.forecast && analytics.forecast.some((d: { revenue: number }) => d.revenue > 0) && (
          <div className="bg-white rounded-xl p-5 border border-[var(--border)] lg:col-span-2">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-[var(--foreground)] text-sm">Revenue Forecast (90-Day)</h3>
              <div className="flex items-center gap-4 text-xs text-[var(--muted-foreground)]">
                <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#D4922A] inline-block" />Actual</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#D4922A] opacity-40 inline-block border-dashed border-t border-[#D4922A]" />Projected</span>
              </div>
            </div>
            <ul className="sr-only">
              {analytics.forecast.map((d: { month: string; revenue: number; projected: boolean }) => (
                <li key={d.month}>{d.month}: {formatCurrency(d.revenue)} ({d.projected ? "projected" : "actual"})</li>
              ))}
            </ul>
            <div aria-hidden="true">
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={analytics.forecast}>
                  <defs>
                    <linearGradient id="forecastGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D4922A" stopOpacity={0.15} />
                      <stop offset="95%" stopColor="#D4922A" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.08)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
                  <Tooltip contentStyle={{ background: "var(--card)", color: "var(--foreground)", borderRadius: "12px", border: "1px solid var(--border)", boxShadow: "0 4px 20px rgba(0,0,0,0.1)", fontSize: "12px" }} formatter={(v: number, _: string, p: any) => [formatCurrency(v), p.payload.projected ? "Projected" : "Actual"]} />
                  <Area type="monotone" dataKey="revenue" stroke="#D4922A" strokeWidth={2.5} fill="url(#forecastGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Client LTV */}
        {analytics?.clientLTV && analytics.clientLTV.length > 0 && (
          <div className="bg-white rounded-xl p-5 border border-[var(--border)]">
            <h3 className="font-bold text-[var(--foreground)] text-sm mb-4">Top Clients by LTV</h3>
            <div className="space-y-3">
              {analytics.clientLTV.slice(0, 6).map((c: { clientId: number; name: string; ltv: number; invoiceCount: number }, i: number) => (
                <div key={c.clientId} className="flex items-center gap-3">
                  <span className="text-xs text-[var(--muted-foreground)] w-4">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between mb-1">
                      <span className="text-sm font-medium text-[var(--foreground)] truncate">{c.name}</span>
                      <span className="text-sm font-bold text-amber-ink ml-2 flex-shrink-0">{formatCurrency(c.ltv)}</span>
                    </div>
                    <div className="h-1.5 bg-[var(--muted)] rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${Math.min((c.ltv / topLtvMax) * 100, 100)}%`, background: i === 0 ? "#D4922A" : "#1B2D4F" }} />
                    </div>
                    <p className="text-[10px] text-[var(--muted-foreground)] mt-0.5">{c.invoiceCount} invoice{c.invoiceCount !== 1 ? "s" : ""}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Referral Sources */}
        {analytics?.referralSources && analytics.referralSources.length > 0 && (
          <div className="bg-white rounded-xl p-5 border border-[var(--border)]">
            <h3 className="font-bold text-[var(--foreground)] text-sm mb-4">Lead Sources</h3>
            <div className="space-y-3">
              {analytics.referralSources.slice(0, 6).map((s: { source: string; count: number }, i: number) => {
                const total = analytics.referralSources.reduce((sum: number, r: { count: number }) => sum + r.count, 0);
                const pct = total > 0 ? Math.round((s.count / total) * 100) : 0;
                const colors = ["#D4922A", "#1B2D4F", "#1E6B45", "#C0392B", "#7A5210", "#6B7280"];
                return (
                  <div key={s.source} className="flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: colors[i % colors.length] }} aria-hidden="true" />
                    <div className="flex-1">
                      <div className="flex justify-between mb-1">
                        <span className="text-sm font-medium text-[var(--foreground)] capitalize">{s.source.replace(/_/g, " ")}</span>
                        <span className="text-xs font-bold text-[var(--muted-foreground)]">{s.count} ({pct}%)</span>
                      </div>
                      <div className="h-1.5 bg-[var(--muted)] rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: colors[i % colors.length] }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export { AnalyticsPanel };
