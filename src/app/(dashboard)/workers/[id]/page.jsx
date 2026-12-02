"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CalendarCheck, Clock, Boxes, Repeat, Timer, Phone, CalendarDays } from "lucide-react";
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useCollection } from "@/hooks/useCollection";
import { useSettings } from "@/contexts/SettingsContext";
import { useData } from "@/contexts/DataContext";
import { addDays, formatCurrency, formatDate, formatMinutes } from "@/lib/utils";
import { attendanceStats, buildArrivals, buildDuty, computePayroll, lateGrace, lateRanking, workerDays } from "@/lib/payroll";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { GaugeStat } from "@/components/ui/GaugeStat";
import { StatCard } from "@/components/ui/StatCard";
import { Segmented } from "@/components/ui/Segmented";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ArrivalTag } from "@/components/business/ArrivalTag";
import { StaffPaymentModal } from "@/components/business/StaffPaymentModal";

const PERIODS = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "all", label: "All time" },
];

function WorkerDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { settings } = useSettings();
  const { data: all, today } = useData();
  const [payModal, setPayModal] = useState({ open: false, type: "advance", payment: null });
  const [period, setPeriod] = useState("30");
  const { data: workers, loading: workersLoading } = useCollection("workers");
  const { data: logs, loading: logsLoading } = useCollection("production_logs");
  const { data: machines } = useCollection("machines");
  const worker = workers.find((w) => w.id === params.id);
  const machineMap = useMemo(() => new Map(machines.map((m) => [m.id, m])), [machines]);
  const cur = settings.currency;
  const grace = lateGrace(settings);

  const workerLogs = useMemo(() => logs.filter((l) => l.worker1_id === params.id || l.worker2_id === params.id), [logs, params.id]);

  // Days worked, duty, overtime: all from the same payroll rules the Salary page uses.
  const duty = useMemo(() => {
    if (!worker) return null;
    const days = workerDays(worker, buildDuty(logs).get(worker.id), settings);
    return {
      days,
      workingDays: days.length,
      dutyShifts: days.reduce((s, d) => s + d.shifts.length, 0),
      otShifts: days.reduce((s, d) => s + d.ot, 0),
      otDays: days.filter((d) => d.ot > 0).slice().reverse(),
    };
  }, [worker, logs, settings]);

  const production = useMemo(
    () => ({
      qty: workerLogs.reduce((s, l) => s + (Number(l.total_quantity) || 0), 0),
      value: workerLogs.reduce((s, l) => s + (Number(l.total_bill) || 0), 0),
    }),
    [workerLogs]
  );

  // Punctuality
  const sinceDate = !today || period === "all" ? "" : addDays(today, -Number(period));
  const arrivals = useMemo(() => buildArrivals(logs, settings).get(params.id) ?? [], [logs, settings, params.id]);
  const att = useMemo(() => attendanceStats(arrivals, settings, sinceDate), [arrivals, settings, sinceDate]);
  const arrivalRows = useMemo(() => (sinceDate ? arrivals.filter((r) => r.date >= sinceDate) : arrivals), [arrivals, sinceDate]);
  const shiftsInPeriod = useMemo(() => {
    const keys = new Set();
    workerLogs.forEach((l) => {
      if (!sinceDate || l.date >= sinceDate) keys.add(`${l.date}|${l.shift}`);
    });
    return keys.size;
  }, [workerLogs, sinceDate]);
  const rank = useMemo(() => {
    const r = lateRanking({ workers: workers.filter((w) => w.status === "active"), logs, settings, sinceDate });
    const i = r.findIndex((x) => x.worker.id === params.id);
    return i === -1 || r[i].recorded === 0 ? null : { pos: i + 1, of: r.filter((x) => x.recorded > 0).length };
  }, [workers, logs, settings, sinceDate, params.id]);
  const chartData = useMemo(
    () => arrivalRows.slice(0, 30).reverse().map((r) => ({ label: `${Number(r.date.slice(8))}/${Number(r.date.slice(5, 7))} ${r.shift === "night" ? "N" : "D"}`, mins: r.mins, time: r.time })),
    [arrivalRows]
  );

  const payrollRow = useMemo(() => {
    if (!worker || !today) return null;
    return computePayroll({ workers: [worker], logs: all.production_logs, staffPayments: all.staff_payments, settings, month: today.slice(0, 7) }).rows[0];
  }, [worker, all.production_logs, all.staff_payments, settings, today]);

  if (workersLoading || logsLoading) return <p className="text-sm text-steel-400">Loading worker profile…</p>;
  if (!worker || !duty) {
    return (
      <div className="space-y-4">
        <Button variant="secondary" onClick={() => router.push("/workers")}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <p className="text-sm text-steel-400">Worker not found.</p>
      </div>
    );
  }
  const initials = String(worker.name ?? "?").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" onClick={() => router.push("/workers")} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button>
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-instrument-600 font-display text-lg font-bold text-white">{initials}</span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-2xl font-bold text-steel-800 dark:text-steel-50">{worker.name}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-steel-500 dark:text-steel-400">
            <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{worker.phone || "No phone"}</span>
            <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />Joined {worker.joining_date ? formatDate(worker.joining_date) : "(date not set)"}</span>
          </p>
        </div>
        <Badge tone={worker.status === "active" ? "green" : "gray"}>{worker.status}</Badge>
      </div>

      {/* Work summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <GaugeStat label="Working Days" value={`${duty.workingDays}`} icon={CalendarCheck} tone="instrument" fill={Math.min(100, duty.workingDays * 3)} />
        <GaugeStat label="Shifts Worked" value={`${duty.dutyShifts}`} subvalue="day + night" icon={Clock} tone="gauge" fill={Math.min(100, duty.dutyShifts * 3)} />
        <GaugeStat label="Overtime Shifts" value={`${duty.otShifts}`} subvalue="both shifts or same name twice" icon={Repeat} tone="ok" fill={Math.min(100, duty.otShifts * 6)} />
        <GaugeStat label="Total Production" value={production.qty.toLocaleString()} subvalue="pieces assisted" icon={Boxes} tone="instrument" fill={Math.min(100, production.qty / 20)} />
      </div>

      {/* Punctuality */}
      <Card>
        <CardHeader>
          <CardTitle><span className="inline-flex items-center gap-2"><Timer className="h-4 w-4 text-instrument-500" /> Arrival &amp; punctuality</span></CardTitle>
          <Segmented options={PERIODS} value={period} onChange={setPeriod} />
        </CardHeader>
        <CardBody className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatCard label="Late times" value={att.late} sub={att.recorded ? `of ${att.recorded} recorded` : "no arrival times yet"} tone="red" valueTone={att.late > 0 ? "red" : "default"} />
            <StatCard label="On time" value={att.onTimePct === null ? "—" : `${att.onTimePct}%`} tone="green" valueTone={att.onTimePct !== null && att.onTimePct >= 90 ? "green" : "default"} />
            <StatCard label="Average late" value={att.late ? formatMinutes(att.avgLate) : "—"} sub="when late" tone="amber" />
            <StatCard label="Longest late" value={att.late ? formatMinutes(att.maxLate) : "—"} tone="amber" />
            <StatCard label="Late rank" value={rank ? `#${rank.pos}` : "—"} sub={rank ? `of ${rank.of} workers (1 = most late)` : "needs arrival times"} tone="gray" />
          </div>
          {shiftsInPeriod > att.recorded && (
            <p className="text-xs text-steel-400">{shiftsInPeriod - att.recorded} of {shiftsInPeriod} shifts in this period have no arrival time, so they are not counted as on time or late.</p>
          )}

          {chartData.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-steel-400">Minutes after shift start (last {chartData.length} recorded shifts)</p>
              <div className="h-48 w-full sm:h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                    <Tooltip formatter={(v, _n, p) => [`${v > 0 ? `${v} min late` : v < 0 ? `${-v} min early` : "on the dot"} (arrived ${p.payload.time})`, ""]} labelFormatter={(l) => l} />
                    <ReferenceLine y={grace} stroke="#C24444" strokeDasharray="4 4" />
                    <Bar dataKey="mins" radius={[3, 3, 0, 0]}>
                      {chartData.map((d, i) => <Cell key={i} fill={d.mins > grace ? "#C24444" : "#4C9A6A"} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-1 text-[11px] text-steel-400">Green = on time, red = later than {grace} minutes after the shift start (change this in Settings). D = day shift, N = night shift.</p>
            </div>
          ) : (
            <p className="rounded-lg bg-steel-50 px-4 py-6 text-center text-sm text-steel-400 dark:bg-steel-900">
              No arrival times recorded in this period. Pick the "Arrived at" time on the <Link href="/production" className="text-instrument-600 underline dark:text-gauge-300">Production Count</Link> page and it will show up here.
            </p>
          )}

          {arrivalRows.length > 0 && (
            <div className="table-scroll rounded-lg border border-steel-100 dark:border-steel-700">
              <table className="w-full text-sm">
                <thead className="bg-steel-50 text-left text-xs uppercase tracking-wide text-steel-400 dark:bg-steel-900">
                  <tr><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Shift</th><th className="px-3 py-2.5">Machine</th><th className="px-3 py-2.5">Arrived</th><th className="px-3 py-2.5">Status</th></tr>
                </thead>
                <tbody>
                  {arrivalRows.slice(0, 15).map((r) => (
                    <tr key={`${r.date}-${r.shift}`} className="border-t border-steel-100 dark:border-steel-700">
                      <td className="whitespace-nowrap px-3 py-2.5">{formatDate(r.date)}</td>
                      <td className="px-3 py-2.5 capitalize">{r.shift}</td>
                      <td className="px-3 py-2.5">{machineMap.get(r.machine_id)?.name ?? "—"}</td>
                      <td className="px-3 py-2.5 font-mono">{r.time}</td>
                      <td className="px-3 py-2.5"><ArrivalTag mins={r.mins} time={r.time} settings={settings} showTime={false} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Overtime */}
      <Card>
        <CardHeader><CardTitle><span className="inline-flex items-center gap-2"><Repeat className="h-4 w-4 text-instrument-500" /> Overtime days</span></CardTitle><span className="text-xs text-steel-400">{formatCurrency(settings.overtime_rate, cur)} per extra shift</span></CardHeader>
        <CardBody>
          {duty.otDays.length === 0 ? (
            <p className="text-sm text-steel-400">No overtime yet.</p>
          ) : (
            <ul className="divide-y divide-steel-100 dark:divide-steel-700">
              {duty.otDays.slice(0, 20).map((d) => (
                <li key={d.date} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{formatDate(d.date)}</span>
                    {d.shifts.length > 1 && <Badge tone="amber">Day + night</Badge>}
                    {d.doubled.length > 0 && <Badge tone="blue">Same name twice ({d.doubled.map((s) => (s === "day" ? "day" : "night")).join(" + ")})</Badge>}
                  </span>
                  <span className="font-mono text-gauge-700 dark:text-gauge-300">{d.ot} OT · {formatCurrency(d.otPay, cur)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {/* Salary */}
      <Card>
        <CardHeader>
          <CardTitle>Salary this month</CardTitle>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPayModal({ open: true, type: "advance", payment: null })}>Give advance</Button>
            <Button size="sm" onClick={() => setPayModal({ open: true, type: "salary", payment: null })}>Pay salary</Button>
          </div>
        </CardHeader>
        <CardBody>
          {payrollRow ? (
            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-5">
              <Mini label="Days present" value={payrollRow.daysPresent} />
              <Mini label="Overtime shifts" value={payrollRow.otShifts} />
              <Mini label="Earned" value={formatCurrency(payrollRow.earned, cur)} />
              <Mini label="Advances + paid" value={formatCurrency(payrollRow.advances + payrollRow.salaryPaid, cur)} />
              <Mini label={payrollRow.closing < 0 ? "Over-advance (owes)" : "Net payable"} value={formatCurrency(Math.abs(payrollRow.closing), cur)} danger={payrollRow.closing < 0} />
            </div>
          ) : null}
          <p className="mt-3 text-xs text-steel-400">Full month-by-month sheet on the <Link href="/salary" className="text-instrument-600 underline dark:text-gauge-300">Salary page</Link>. Pay per day {formatCurrency(payrollRow?.rate ?? 0, cur)}.</p>
        </CardBody>
      </Card>
      <StaffPaymentModal open={payModal.open} workerId={worker.id} type={payModal.type} payment={payModal.payment} onClose={() => setPayModal({ ...payModal, open: false })} />

      {/* Production */}
      <Card>
        <CardHeader><CardTitle>Production Value Contributed</CardTitle></CardHeader>
        <CardBody>
          <p className="font-display text-3xl font-bold text-instrument-600 dark:text-gauge-300">{formatCurrency(production.value, cur)}</p>
          <p className="mt-1 text-xs text-steel-400">Estimated value of the shifts this worker took part in (counted pieces × price). Not wages and not money received.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader><CardTitle>Recent Production</CardTitle></CardHeader>
        <CardBody className="table-scroll p-0">
          <table className="w-full text-sm">
            <thead className="bg-steel-50 text-left text-xs uppercase tracking-wide text-steel-400 dark:bg-steel-900">
              <tr>
                <th className="px-4 py-3">Date</th><th className="px-4 py-3">Shift</th><th className="px-4 py-3">Machine</th>
                <th className="px-4 py-3 text-right">Qty</th><th className="px-4 py-3 text-right">Value</th>
              </tr>
            </thead>
            <tbody>
              {workerLogs.slice(0, 10).map((log) => (
                <tr key={log.id} className="border-t border-steel-100 dark:border-steel-700">
                  <td className="whitespace-nowrap px-4 py-3">{formatDate(log.date)}</td>
                  <td className="px-4 py-3 capitalize">{log.shift}</td>
                  <td className="px-4 py-3">{machineMap.get(log.machine_id)?.name ?? "—"}</td>
                  <td className="px-4 py-3 text-right font-mono">{log.total_quantity}</td>
                  <td className="px-4 py-3 text-right font-mono">{formatCurrency(log.total_bill, cur)}</td>
                </tr>
              ))}
              {workerLogs.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-steel-400">No production logged for this worker yet.</td></tr>}
            </tbody>
          </table>
        </CardBody>
      </Card>
    </div>
  );
}

function Mini({ label, value, danger }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-steel-400">{label}</p>
      <p className={`font-mono text-lg font-semibold ${danger ? "text-danger" : ""}`}>{value}</p>
    </div>
  );
}

export { WorkerDetailPage as default };
