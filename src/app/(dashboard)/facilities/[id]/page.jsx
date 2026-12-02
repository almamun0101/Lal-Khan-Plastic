"use client";
import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Plus, Trash2, Zap, Wallet, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useData } from "@/contexts/DataContext";
import { useSettings } from "@/contexts/SettingsContext";
import { deleteDocById, errorMessage, logActivity, notifySaved } from "@/lib/firestore-service";
import { FACILITY_TYPE_META, isMeter, monthlySeries, rechargeBreakdown } from "@/lib/facilities";
import { formatCurrency, formatDate } from "@/lib/utils";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { StatCard } from "@/components/ui/StatCard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { MethodBadge } from "@/components/business/badges";
import { FacilityFormModal } from "@/components/business/FacilityFormModal";
import { FacilityBillModal } from "@/components/business/FacilityBillModal";
import { FacilityPaymentModal } from "@/components/business/FacilityPaymentModal";

const STATE_TONE = { paid: "green", partial: "amber", unpaid: "red" };

export default function FacilityDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { settings } = useSettings();
  const { data, biz, loaded } = useData();
  const cur = settings.currency;
  const fmt = (n) => formatCurrency(n, cur);
  const [edit, setEdit] = useState(false);
  const [billModal, setBillModal] = useState({ open: false, bill: null });
  const [payModal, setPayModal] = useState({ open: false, payment: null, billId: "" });
  const [del, setDel] = useState(null); // { kind: "bill" | "payment", item }
  const [busy, setBusy] = useState(false);

  const facility = data.facilities.find((f) => f.id === id);
  const stat = biz.facilityStats.find((s) => s.id === id);
  const bills = useMemo(() => data.facility_bills.filter((b) => b.facility_id === id), [data.facility_bills, id]);
  const payments = useMemo(() => data.facility_payments.filter((p) => p.facility_id === id), [data.facility_payments, id]);
  const series = useMemo(() => monthlySeries(bills), [bills]);
  const chart = series.slice(-12).map((r) => ({ label: r.month.slice(2), amount: r.amount, energy: r.energy }));

  if (!loaded) return <p className="text-sm text-steel-400">Loading…</p>;
  if (!facility) {
    return (
      <div className="space-y-4">
        <Button variant="secondary" onClick={() => router.push("/facilities")}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <p className="text-sm text-steel-400">Place not found.</p>
      </div>
    );
  }
  const meter = isMeter(facility);
  const meta = FACILITY_TYPE_META[facility.type];

  async function remove() {
    setBusy(true);
    try {
      if (del.kind === "bill") {
        // A recharge's own payment goes with it.
        const pay = data.facility_payments.find((p) => p.id === `${del.item.id}_pay`);
        if (pay) await deleteDocById("facility_payments", pay.id);
        notifySaved(await deleteDocById("facility_bills", del.item.id), "Deleted");
        logActivity("deleted", "facility bill", `${facility.name} ${fmt(del.item.amount)} (${del.item.month || del.item.date})`);
      } else {
        notifySaved(await deleteDocById("facility_payments", del.item.id), "Deleted");
        logActivity("deleted", "facility payment", `${facility.name} ${fmt(del.item.amount)} on ${del.item.date}`);
      }
      setDel(null);
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" onClick={() => router.push("/facilities")} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-2xl font-bold text-steel-800 dark:text-steel-50">{facility.name}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-steel-500">
            <Badge tone={meta?.tone ?? "gray"}>{meta?.label}</Badge>
            {facility.status === "inactive" && <Badge>Inactive</Badge>}
            <span>{facility.provider || "No landlord / provider"}{facility.phone ? ` · ${facility.phone}` : ""}{facility.meter_no ? ` · Meter ${facility.meter_no}` : ""}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" /> Edit</Button>
          <Button variant="secondary" size="sm" onClick={() => setBillModal({ open: true, bill: null })}>{meter ? <><Zap className="h-4 w-4" /> Recharge</> : <><Plus className="h-4 w-4" /> Add bill</>}</Button>
          {!meter && <Button size="sm" onClick={() => setPayModal({ open: true, payment: null, billId: "" })} disabled={!stat || (stat.due <= 0.004 && stat.credit <= 0)}><Wallet className="h-4 w-4" /> Pay</Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Total billed" value={fmt(stat?.billed ?? 0)} tone="blue" />
        <StatCard label="Total paid" value={fmt(stat?.paid ?? 0)} tone="green" valueTone="green" />
        <StatCard label="Due" value={fmt(stat?.due ?? 0)} tone={stat?.due > 0.004 ? "red" : "gray"} valueTone={stat?.due > 0.004 ? "red" : "default"} sub={stat?.credit > 0 ? `Advance ${fmt(stat.credit)}` : stat?.overdue_count ? `${stat.overdue_count} overdue` : undefined} />
        <StatCard label={meter ? "Default charges" : "Per month"} value={meter ? fmt((Number(facility.demand_charge) || 0) + (Number(facility.meter_charge) || 0)) : fmt(facility.monthly_amount ?? 0)} tone="gray" sub={meter ? "demand + meter" : facility.due_day ? `Due on day ${facility.due_day}` : undefined} />
      </div>
      {facility.deposit > 0 && <p className="text-xs text-steel-400">Advance / deposit held by the {meter ? "provider" : "landlord"}: {fmt(facility.deposit)} (a record only; it is not counted as a cost).</p>}

      {series.length > 0 && (
        <Card>
          <CardHeader><CardTitle>{meter ? "Electricity spent per month" : "Billed per month"}</CardTitle></CardHeader>
          <CardBody>
            <div className="h-48 sm:h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} width={48} />
                  <Tooltip formatter={(v) => fmt(v)} />
                  <Bar dataKey="amount" name="Amount" fill="#2F6FB5" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {meter && (
              <div className="table-scroll mt-4 rounded-lg border border-steel-100 dark:border-steel-700">
                <table className="w-full text-sm">
                  <thead className="bg-steel-50 text-left text-xs uppercase tracking-wide text-steel-400 dark:bg-steel-900"><tr><th className="px-3 py-2.5">Month</th><th className="px-3 py-2.5 text-right">Recharges</th><th className="px-3 py-2.5 text-right">Spent</th><th className="px-3 py-2.5 text-right">Charges</th><th className="px-3 py-2.5 text-right">Units</th><th className="px-3 py-2.5 text-right">vs last month</th></tr></thead>
                  <tbody>
                    {[...series].reverse().slice(0, 12).map((r) => (
                      <tr key={r.month} className="border-t border-steel-100 dark:border-steel-700">
                        <td className="px-3 py-2.5 font-medium">{r.month}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{r.count}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{fmt(r.amount)}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-steel-500">{fmt(r.charges)}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{r.units || "—"}</td>
                        <td className={`px-3 py-2.5 text-right font-mono ${r.change > 0 ? "text-danger" : r.change < 0 ? "text-ok" : "text-steel-400"}`}>
                          {r.change == null ? "—" : <span className="inline-flex items-center gap-1">{r.change > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : r.change < 0 ? <ArrowDownRight className="h-3.5 w-3.5" /> : null}{fmt(Math.abs(r.change))}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>{meter ? "Recharges & bills" : "Bills"}</CardTitle></CardHeader>
        <CardBody className="table-scroll p-0">
          <table className="w-full text-sm">
            <thead className="bg-steel-50 text-left text-xs uppercase tracking-wide text-steel-400 dark:bg-steel-900">
              <tr><th className="px-4 py-3">{meter ? "Date" : "Month"}</th><th className="px-4 py-3 text-right">Amount</th>{meter && <th className="px-4 py-3 text-right">Energy bought</th>}<th className="px-4 py-3 text-right">Paid</th><th className="px-4 py-3 text-right">Due</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr>
            </thead>
            <tbody>
              {(stat?.rows ?? []).map((r) => (
                <tr key={r.bill.id} className="border-t border-steel-100 dark:border-steel-700">
                  <td className="whitespace-nowrap px-4 py-3">{meter ? formatDate(r.bill.date) : <><span className="font-medium">{r.bill.month || formatDate(r.bill.date)}</span><span className="block text-xs text-steel-400">due {formatDate(r.due_date)}</span></>}{r.bill.note && <span className="block text-xs text-steel-400">{r.bill.note}</span>}</td>
                  <td className="px-4 py-3 text-right font-mono">{fmt(r.total)}</td>
                  {meter && <td className="px-4 py-3 text-right font-mono text-steel-500">{fmt(rechargeBreakdown(r.bill).energy)}{r.bill.units ? <span className="block text-xs text-steel-400">{r.bill.units} kWh</span> : null}</td>}
                  <td className="px-4 py-3 text-right font-mono text-ok">{fmt(r.paid)}</td>
                  <td className={`px-4 py-3 text-right font-mono ${r.due > 0.004 ? "font-semibold text-danger" : "text-steel-400"}`}>{fmt(r.due)}</td>
                  <td className="px-4 py-3"><Badge tone={r.overdue ? "red" : STATE_TONE[r.state]}>{r.overdue ? `Overdue ${r.days_overdue}d` : r.state === "paid" ? "Paid" : r.state === "partial" ? "Part paid" : "Unpaid"}</Badge></td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {r.due > 0.004 && <Button size="sm" variant="secondary" onClick={() => setPayModal({ open: true, payment: null, billId: r.bill.id })}>Pay</Button>}
                      <button onClick={() => setBillModal({ open: true, bill: r.bill })} className="rounded-md p-2 text-steel-400 hover:bg-steel-100 hover:text-instrument-600 dark:hover:bg-steel-700" aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => setDel({ kind: "bill", item: r.bill })} className="rounded-md p-2 text-steel-400 hover:bg-danger/10 hover:text-danger" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {(stat?.rows ?? []).length === 0 && <tr><td colSpan={meter ? 7 : 6} className="px-4 py-10 text-center text-steel-400">{meter ? 'No recharges yet. Use "Recharge".' : 'No bills yet. Use "Generate rent bills" on the Facilities page, or "Add bill".'}</td></tr>}
            </tbody>
          </table>
        </CardBody>
      </Card>

      <Card>
        <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
        <CardBody className="table-scroll p-0">
          <table className="w-full text-sm">
            <thead className="bg-steel-50 text-left text-xs uppercase tracking-wide text-steel-400 dark:bg-steel-900"><tr><th className="px-4 py-3">Date</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3">Method</th><th className="px-4 py-3">For</th><th className="px-4 py-3">Reference</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
            <tbody>
              {payments.map((p) => {
                const b = bills.find((x) => x.id === p.bill_id);
                const recharge = p.id.endsWith("_pay");
                return (
                  <tr key={p.id} className="border-t border-steel-100 dark:border-steel-700">
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(p.date)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{fmt(p.amount)}</td>
                    <td className="px-4 py-3"><MethodBadge method={p.method} /></td>
                    <td className="px-4 py-3 text-xs text-steel-500">{b ? (b.month || formatDate(b.date)) : "Oldest unpaid"}</td>
                    <td className="px-4 py-3 text-xs text-steel-500">{p.reference}{p.notes ? ` · ${p.notes}` : ""}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {!recharge && <button onClick={() => setPayModal({ open: true, payment: p, billId: "" })} className="rounded-md p-2 text-steel-400 hover:bg-steel-100 hover:text-instrument-600 dark:hover:bg-steel-700" aria-label="Edit"><Pencil className="h-4 w-4" /></button>}
                        <button onClick={() => setDel({ kind: "payment", item: p })} className="rounded-md p-2 text-steel-400 hover:bg-danger/10 hover:text-danger" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {payments.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-steel-400">No payments yet.</td></tr>}
            </tbody>
          </table>
        </CardBody>
      </Card>

      <FacilityFormModal open={edit} facility={facility} onClose={() => setEdit(false)} />
      <FacilityBillModal open={billModal.open} bill={billModal.bill} facilityId={id} onClose={() => setBillModal({ ...billModal, open: false })} />
      <FacilityPaymentModal open={payModal.open} payment={payModal.payment} facilityId={id} billId={payModal.billId} onClose={() => setPayModal({ ...payModal, open: false })} />
      <ConfirmDialog target={del} title={del?.kind === "bill" ? "Delete this bill?" : "Delete this payment?"} busy={busy} onCancel={() => setDel(null)} onConfirm={remove}>
        {del?.kind === "bill" ? "The bill and any recharge payment saved with it are removed. Other payments you recorded stay and will pay the next oldest bill." : `This removes the payment of ${del ? fmt(del.item.amount) : ""} and increases what is due.`}
      </ConfirmDialog>
    </div>
  );
}
