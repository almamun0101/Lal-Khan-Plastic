"use client";
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { Building2, Zap, Plus, Pencil, Trash2, ArrowRight, CalendarPlus, Download, Upload, Warehouse, BedDouble, Factory, Wrench, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useData } from "@/contexts/DataContext";
import { useSettings } from "@/contexts/SettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import { createDoc, deleteDocById, errorMessage, logActivity, notifySaved } from "@/lib/firestore-service";
import { FACILITY_TYPES, FACILITY_TYPE_META, exportRows, isMeter, missingMonthlyBills, monthOf, monthlyBillDoc, monthlySeries, parseRechargeRows, addMonths } from "@/lib/facilities";
import { formatCurrency, formatDate, round2 } from "@/lib/utils";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Input, Label } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { Segmented } from "@/components/ui/Segmented";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FacilityFormModal } from "@/components/business/FacilityFormModal";
import { FacilityBillModal } from "@/components/business/FacilityBillModal";
import { FacilityPaymentModal } from "@/components/business/FacilityPaymentModal";

const TYPE_ICON = { factory_rent: Factory, godown: Warehouse, staff_room: BedDouble, electricity: Zap, other: Wrench };

export default function FacilitiesPage() {
  const { settings } = useSettings();
  const { user } = useAuth();
  const { data, biz, today, loaded } = useData();
  const cur = settings.currency;
  const fmt = (n) => formatCurrency(n, cur);
  const [filter, setFilter] = useState("all");
  const [month, setMonth] = useState("");
  const [placeModal, setPlaceModal] = useState({ open: false, facility: null, type: "factory_rent" });
  const [billModal, setBillModal] = useState({ open: false, facilityId: "" });
  const [payModal, setPayModal] = useState({ open: false, facilityId: "" });
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null); // import preview
  const fileRef = useRef(null);
  const syncRef = useRef(null);

  const curMonth = month || (today ? today.slice(0, 7) : "");
  const stats = biz.facilityStats;
  const totals = biz.facilityTotals;
  const statById = useMemo(() => new Map(stats.map((s) => [s.id, s])), [stats]);
  const places = data.facilities.filter((f) => filter === "all" || f.type === filter);
  const paidThisMonth = useMemo(() => round2(data.facility_payments.filter((p) => monthOf(p.date) === (today ?? "").slice(0, 7)).reduce((s, p) => s + Number(p.amount || 0), 0)), [data.facility_payments, today]);

  // Bills still to create, from each place's start month up to the chosen month.
  const toGenerate = useMemo(() => {
    if (!curMonth) return [];
    const out = [];
    data.facilities.forEach((f) => {
      if (f.status === "inactive" || isMeter(f)) return;
      let m = monthOf(f.start_date) || curMonth;
      if (m < addMonths(curMonth, -36)) m = addMonths(curMonth, -36);
      for (; m <= curMonth; m = addMonths(m, 1)) if (missingMonthlyBills([f], data.facility_bills, m).length) out.push({ f, m });
    });
    return out;
  }, [data.facilities, data.facility_bills, curMonth]);

  async function generate() {
    setBusy(true);
    try {
      for (const { f, m } of toGenerate) {
        const d = monthlyBillDoc(f, m, Date.now());
        await createDoc("facility_bills", { ...d.data, created_by: user?.email ?? "" }, d.id);
      }
      toast.success(`${toGenerate.length} rent bill${toGenerate.length === 1 ? "" : "s"} created`);
      logActivity("created", "facility bills", `${toGenerate.length} rent bills up to ${curMonth}`);
    } catch (err) {
      toast.error(errorMessage(err, "Could not create bills"));
    } finally {
      setBusy(false);
    }
  }

  async function removePlace() {
    setBusy(true);
    try {
      notifySaved(await deleteDocById("facilities", deleting.id), "Deleted");
      logActivity("deleted", "facility", deleting.name);
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete"));
    } finally {
      setBusy(false);
    }
  }

  // ----- sync: export / import ------------------------------------------------
  function exportExcel() {
    const sheets = exportRows({ facilities: data.facilities, bills: data.facility_bills, payments: data.facility_payments });
    const wb = XLSX.utils.book_new();
    Object.entries(sheets).forEach(([name, rows]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{}]), name));
    XLSX.writeFile(wb, `rent-electricity-${today ?? "export"}.xlsx`);
  }
  function exportSyncFile() {
    const payload = { type: "facilities-sync", version: 1, exported_at: new Date().toISOString(), facilities: data.facilities, facility_bills: data.facility_bills, facility_payments: data.facility_payments };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    a.download = `facilities-sync-${today ?? "export"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function onSyncFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      if (json.type !== "facilities-sync") throw new Error("This is not a facilities sync file.");
      const pick = (arr, existing) => (Array.isArray(arr) ? arr.filter((x) => x?.id && !existing.some((y) => y.id === x.id)) : []);
      setPreview({ kind: "sync", facilities: pick(json.facilities, data.facilities), bills: pick(json.facility_bills, data.facility_bills), payments: pick(json.facility_payments, data.facility_payments) });
    } catch (err) {
      toast.error(err.message || "Could not read that file");
    }
  }

  async function onRechargeFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false, dateNF: "yyyy-mm-dd" });
      const { items, skipped } = parseRechargeRows(rows);
      const meters = data.facilities.filter(isMeter);
      const match = (name) => meters.find((m) => name && (m.name.toLowerCase() === name.toLowerCase() || (m.meter_no && m.meter_no.toLowerCase() === name.toLowerCase())));
      const fallback = meters[0]?.id ?? "";
      const withPlace = items.map((it) => ({ ...it, facility_id: match(it.placeName)?.id ?? "", matched: !!match(it.placeName) }));
      setPreview({ kind: "recharges", items: withPlace, skipped, fallback, noMeters: meters.length === 0 });
    } catch {
      toast.error("Could not read that spreadsheet. Use .xlsx or .csv with a Date and an Amount column.");
    }
  }

  async function applyPreview() {
    setBusy(true);
    try {
      if (preview.kind === "sync") {
        for (const f of preview.facilities) await createDoc("facilities", Object.fromEntries(Object.entries(f).filter(([k]) => k !== "id")), f.id);
        for (const b of preview.bills) await createDoc("facility_bills", Object.fromEntries(Object.entries(b).filter(([k]) => k !== "id")), b.id);
        for (const p of preview.payments) await createDoc("facility_payments", Object.fromEntries(Object.entries(p).filter(([k]) => k !== "id")), p.id);
        toast.success("Sync file imported");
        logActivity("imported", "facilities", `${preview.facilities.length} places, ${preview.bills.length} bills, ${preview.payments.length} payments`);
      } else {
        let added = 0;
        for (const it of preview.items) {
          const facility_id = it.facility_id || preview.fallback;
          if (!facility_id) continue;
          // Same place + date + amount already saved = skip, so importing a file twice is safe.
          if (data.facility_bills.some((b) => b.facility_id === facility_id && b.date === it.date && Math.abs(Number(b.amount) - it.amount) < 0.005)) continue;
          const id = `imp_${facility_id}_${it.date}_${Math.round(it.amount * 100)}_${it.row}`;
          const now = Date.now();
          await createDoc("facility_bills", { facility_id, kind: "recharge", month: monthOf(it.date), date: it.date, due_date: it.date, amount: it.amount, demand_charge: it.demand_charge || null, meter_charge: it.meter_charge || null, units: it.units || null, source: it.source, paid_by: it.paid_by, note: it.note, created_at: now, updated_at: now, created_by: user?.email ?? "", imported: true }, id);
          await createDoc("facility_payments", { facility_id, bill_id: id, amount: it.amount, date: it.date, method: "cash", reference: "Recharge", notes: it.paid_by ? `Paid by ${it.paid_by}` : "", created_at: now, updated_at: now, created_by: user?.email ?? "" }, `${id}_pay`);
          added++;
        }
        toast.success(`${added} recharge${added === 1 ? "" : "s"} imported${added < preview.items.length ? ` (${preview.items.length - added} already existed)` : ""}`);
        logActivity("imported", "electricity recharges", `${added} rows`);
      }
      setPreview(null);
    } catch (err) {
      toast.error(errorMessage(err, "Import failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rent & Electricity"
        description="Factory rent, godown, staff room rent and electricity meters. Bills and payments flow into Finance, Dashboard and Analytics automatically."
        actions={
          <>
            <Button variant="secondary" onClick={() => setBillModal({ open: true, facilityId: "" })} disabled={!data.facilities.length}><Zap className="h-4 w-4" /> Add recharge / bill</Button>
            <Button onClick={() => setPlaceModal({ open: true, facility: null, type: "factory_rent" })}><Plus className="h-4 w-4" /> Add place</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Fixed per month" value={fmt(totals.monthly_fixed)} icon={Building2} tone="blue" sub="Rent of active places" />
        <StatCard label="Due now" value={fmt(totals.due)} tone={totals.due > 0 ? "amber" : "green"} valueTone={totals.due > 0 ? "default" : "green"} sub={totals.credit > 0 ? `Advance paid ${fmt(totals.credit)}` : "Billed but not paid"} />
        <StatCard label="Overdue" value={fmt(totals.overdue_amount)} tone="red" valueTone={totals.overdue_amount > 0 ? "red" : "default"} sub={`${totals.overdue_count} bill${totals.overdue_count === 1 ? "" : "s"}`} />
        <StatCard label="Paid this month" value={fmt(paidThisMonth)} tone="gray" sub={`All time ${fmt(totals.paid)}`} />
      </div>

      <Card>
        <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <Label>Generate rent bills up to</Label>
              <Input type="month" value={curMonth} onChange={(e) => setMonth(e.target.value)} className="w-44" />
            </div>
            <Button onClick={generate} loading={busy} disabled={toGenerate.length === 0}><CalendarPlus className="h-4 w-4" /> {toGenerate.length ? `Create ${toGenerate.length} bill${toGenerate.length === 1 ? "" : "s"}` : "All bills created"}</Button>
          </div>
          <p className="max-w-md text-xs text-steel-400">Creates each active place's monthly rent bill (from its start month). Safe to press again: it never creates a month twice.</p>
        </CardBody>
      </Card>

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Segmented value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, ...FACILITY_TYPES.map((t) => ({ value: t.value, label: t.label.split(" / ")[0].split(" (")[0] }))]} />
      </div>

      {!loaded ? (
        <p className="text-sm text-steel-400">Loading…</p>
      ) : places.length === 0 ? (
        <Card><CardBody><EmptyState icon={Building2} title={data.facilities.length ? "No place of this type." : "Nothing added yet"} action={!data.facilities.length && <Button onClick={() => setPlaceModal({ open: true, facility: null, type: "factory_rent" })}><Plus className="h-4 w-4" /> Add your first place</Button>}>{!data.facilities.length && "Add the factory, godown, staff room and your electricity meter(s) to track rent and bills."}</EmptyState></CardBody></Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {places.map((f) => {
            const s = statById.get(f.id);
            const meter = isMeter(f);
            const Icon = TYPE_ICON[f.type] ?? Building2;
            const meta = FACILITY_TYPE_META[f.type];
            const series = meter ? monthlySeries(data.facility_bills.filter((b) => b.facility_id === f.id)) : [];
            const thisM = series.find((r) => r.month === (today ?? "").slice(0, 7));
            const last = series[series.length - 1];
            const lastBill = s?.rows[0]?.bill;
            return (
              <Card key={f.id} className="flex flex-col transition-shadow hover:shadow-lg">
                <CardBody className="flex flex-1 flex-col gap-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-instrument-500/10 text-instrument-600 dark:text-instrument-400"><Icon className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1">
                      <Link href={`/facilities/${f.id}`} className="block truncate font-display text-base font-semibold text-instrument-600 hover:underline dark:text-gauge-300">{f.name}</Link>
                      <p className="truncate text-xs text-steel-500">{f.provider || "No landlord / provider set"}{f.meter_no ? ` · Meter ${f.meter_no}` : ""}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        <Badge tone={meta?.tone ?? "gray"}>{meta?.label ?? f.type}</Badge>
                        {f.status === "inactive" && <Badge>Inactive</Badge>}
                        {s?.overdue_count > 0 && <Badge tone="red">{s.overdue_count} overdue</Badge>}
                        {s && s.due <= 0.004 && s.bills_count > 0 && <Badge tone="green">All paid</Badge>}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <button onClick={() => setPlaceModal({ open: true, facility: f, type: f.type })} className="rounded-md p-2 text-steel-400 hover:bg-steel-100 hover:text-instrument-600 dark:hover:bg-steel-700" aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => (s?.bills_count || s?.paid ? toast.error("This place has bills or payments, so it can't be deleted. Mark it Inactive instead.") : setDeleting(f))} className="rounded-md p-2 text-steel-400 hover:bg-danger/10 hover:text-danger" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>

                  {meter ? (
                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-steel-50 p-3 dark:bg-steel-900">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">This month</p>
                        <p className="truncate font-mono text-sm font-semibold">{fmt(thisM?.amount ?? 0)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Last recharge</p>
                        <p className="truncate font-mono text-sm">{lastBill ? `${fmt(lastBill.amount)} · ${formatDate(lastBill.date)}` : "None yet"}</p>
                      </div>
                      {last && last.change != null && last.change !== 0 && (
                        <p className={`col-span-2 flex items-center gap-1 text-xs ${last.change > 0 ? "text-danger" : "text-ok"}`}>
                          {last.change > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                          {fmt(Math.abs(last.change))} {last.change > 0 ? "more" : "less"} than the month before ({last.month})
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-steel-50 p-3 text-center dark:bg-steel-900">
                      <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Per month</p><p className="truncate font-mono text-sm font-semibold">{fmt(f.monthly_amount ?? 0)}</p></div>
                      <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Due</p><p className={`truncate font-mono text-sm font-semibold ${s?.due > 0.004 ? "text-danger" : "text-steel-400"}`}>{fmt(s?.due ?? 0)}</p></div>
                      <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Next due</p><p className="truncate text-sm">{s?.next_due ? formatDate(s.next_due) : f.due_day ? `Day ${f.due_day}` : "—"}</p></div>
                    </div>
                  )}

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-steel-100 pt-3 text-xs dark:border-steel-700">
                    <span className="text-steel-500">{s?.last_payment_date ? `Last paid ${formatDate(s.last_payment_date)}` : "No payment yet"}</span>
                    <span className="flex gap-2">
                      {meter ? <Button size="sm" onClick={() => setBillModal({ open: true, facilityId: f.id })}><Zap className="h-3.5 w-3.5" /> Recharge</Button> : <Button size="sm" onClick={() => setPayModal({ open: true, facilityId: f.id })} disabled={!s || s.due <= 0.004}>Pay</Button>}
                      <Link href={`/facilities/${f.id}`}><Button size="sm" variant="secondary">Open <ArrowRight className="h-3.5 w-3.5" /></Button></Link>
                    </span>
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>Sync &amp; import</CardTitle></CardHeader>
        <CardBody className="space-y-4">
          <p className="text-sm text-steel-500 dark:text-steel-400">
            Everything here lives in the same database as orders, salary and production, so it is already synced across phones and computers, and into Finance and Analytics. These tools move data in and out:
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-steel-200 p-4 dark:border-steel-700">
              <p className="text-sm font-semibold">Export</p>
              <p className="mb-3 mt-1 text-xs text-steel-400">Excel for your accountant, or a sync file to load into another copy of this app.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={exportExcel}><Download className="h-4 w-4" /> Excel</Button>
                <Button size="sm" variant="secondary" onClick={exportSyncFile}><Download className="h-4 w-4" /> Sync file (.json)</Button>
              </div>
            </div>
            <div className="rounded-xl border border-steel-200 p-4 dark:border-steel-700">
              <p className="text-sm font-semibold">Import</p>
              <p className="mb-3 mt-1 text-xs text-steel-400">Recharge sheet (.xlsx / .csv with Date, Meter, Amount, Demand, Meter charge, Paid by, Source) from Meterly or FactoryBill. Or a sync file. Nothing is added twice.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> Recharge sheet</Button>
                <Button size="sm" variant="secondary" onClick={() => syncRef.current?.click()}><Upload className="h-4 w-4" /> Sync file</Button>
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={onRechargeFile} />
                <input ref={syncRef} type="file" accept=".json,application/json" className="hidden" onChange={onSyncFile} />
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      <FacilityFormModal open={placeModal.open} facility={placeModal.facility} defaultType={placeModal.type} onClose={() => setPlaceModal({ ...placeModal, open: false })} />
      <FacilityBillModal open={billModal.open} facilityId={billModal.facilityId} onClose={() => setBillModal({ ...billModal, open: false })} />
      <FacilityPaymentModal open={payModal.open} facilityId={payModal.facilityId} onClose={() => setPayModal({ ...payModal, open: false })} />
      <ConfirmDialog target={deleting} title="Delete place?" busy={busy} onCancel={() => setDeleting(null)} onConfirm={removePlace}>
        {deleting?.name} has no bills or payments, so nothing else is affected.
      </ConfirmDialog>

      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.kind === "sync" ? "Import sync file" : "Import recharges"} size="xl">
        {preview?.kind === "sync" && (
          <div className="space-y-4 text-sm">
            <p>New records found in this file (anything already here is left alone):</p>
            <ul className="list-inside list-disc text-steel-600 dark:text-steel-300"><li>{preview.facilities.length} places</li><li>{preview.bills.length} bills</li><li>{preview.payments.length} payments</li></ul>
            <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setPreview(null)}>Cancel</Button><Button loading={busy} onClick={applyPreview} disabled={!preview.facilities.length && !preview.bills.length && !preview.payments.length}>Import</Button></div>
          </div>
        )}
        {preview?.kind === "recharges" && (
          <div className="space-y-4 text-sm">
            {preview.noMeters ? (
              <p className="rounded-lg bg-gauge-50 px-3 py-2 text-gauge-700 dark:bg-gauge-900/20 dark:text-gauge-300">Add an electricity meter first (Add place → Electricity meter), then import.</p>
            ) : (
              <>
                <p>{preview.items.length} recharge{preview.items.length === 1 ? "" : "s"} found, total <strong className="font-mono">{fmt(preview.items.reduce((s, i) => s + i.amount, 0))}</strong>.{preview.skipped.length > 0 && ` ${preview.skipped.length} row(s) skipped.`}</p>
                {preview.items.some((i) => !i.matched) && (
                  <div className="max-w-xs"><Label>Rows with no matching meter go to</Label>
                    <Select value={preview.fallback} onChange={(e) => setPreview({ ...preview, fallback: e.target.value })}>{data.facilities.filter(isMeter).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
                  </div>
                )}
                <div className="table-scroll max-h-64 rounded-lg border border-steel-100 dark:border-steel-700">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-steel-50 text-left uppercase tracking-wide text-steel-400 dark:bg-steel-900"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Meter</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2">Paid by</th></tr></thead>
                    <tbody>{preview.items.slice(0, 100).map((i) => <tr key={i.row} className="border-t border-steel-100 dark:border-steel-700"><td className="px-3 py-1.5">{i.date}</td><td className="px-3 py-1.5">{i.placeName || "—"}{!i.matched && <span className="text-gauge-600"> (no match)</span>}</td><td className="px-3 py-1.5 text-right font-mono">{fmt(i.amount)}</td><td className="px-3 py-1.5">{i.paid_by}</td></tr>)}</tbody>
                  </table>
                </div>
                {preview.skipped.length > 0 && <p className="text-xs text-steel-400">Skipped: {preview.skipped.slice(0, 5).map((s) => `row ${s.row} (${s.reason})`).join(", ")}{preview.skipped.length > 5 ? "…" : ""}</p>}
                <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setPreview(null)}>Cancel</Button><Button loading={busy} onClick={applyPreview} disabled={!preview.items.length}>Import {preview.items.length}</Button></div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
