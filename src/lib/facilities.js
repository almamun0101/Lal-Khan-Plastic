// =============================================================================
// facilities.js — factory rent, godown (warehouse) rent, staff room rent,
// electricity and similar running costs of the premises. Pure functions.
//
// Three collections (all in the same Firebase database as everything else, so
// Finance, Dashboard and Analytics pick them up automatically):
//   facilities          one per place / meter: type, name, landlord, monthly amount, due day…
//   facility_bills      what is owed: a monthly rent bill, or an electricity bill / recharge
//   facility_payments   money actually paid (optionally tied to one bill)
//
// RULES
//   * A bill is a cost when it is billed (profit); a payment is cash out when it is paid.
//   * A payment tied to a bill pays that bill; any other payment pays that place's
//     OLDEST unpaid bill first; whatever is left is an advance (credit).
//   * Electricity is usually a prepaid meter RECHARGE: the bill and its payment are
//     created together, so nothing stays due. Demand charge and meter charge are
//     kept on the recharge, so the energy you actually bought = amount − charges.
// =============================================================================
import { addDays, diffDays, round2 } from "./utils.js";

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const pad = (n) => String(n).padStart(2, "0");

export const FACILITY_TYPES = [
  { value: "factory_rent", label: "Factory rent", kind: "rent", tone: "blue" },
  { value: "godown", label: "Godown / warehouse", kind: "rent", tone: "amber" },
  { value: "staff_room", label: "Staff room rent", kind: "rent", tone: "purple" },
  { value: "electricity", label: "Electricity meter", kind: "meter", tone: "green" },
  { value: "other", label: "Other (gas, water, internet…)", kind: "rent", tone: "gray" },
];
export const FACILITY_TYPE_META = Object.fromEntries(FACILITY_TYPES.map((t) => [t.value, t]));
export const isMeter = (f) => f?.type === "electricity";

export const monthOf = (iso) => String(iso ?? "").slice(0, 7);

/** "2026-11" shifted by n months. */
export function addMonths(month, n) {
  const [y, m] = String(month).split("-").map(Number);
  if (!y || !m) return month;
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

/** Due date of a monthly rent bill: the facility's due day (1–28) in that month. */
export function dueDateFor(facility, month) {
  const day = Math.min(28, Math.max(1, Math.round(num(facility?.due_day)) || 1));
  return `${month}-${pad(day)}`;
}

/** Electricity recharge: what the amount really bought after the fixed charges. */
export function rechargeBreakdown(bill) {
  const amount = Math.max(0, num(bill?.amount));
  const demand = Math.max(0, num(bill?.demand_charge));
  const meter = Math.max(0, num(bill?.meter_charge));
  return { amount, demand, meter, charges: round2(demand + meter), energy: round2(Math.max(0, amount - demand - meter)) };
}

/**
 * Spreads a place's payments over its bills (see RULES). Returns the bills with
 * paid / due / state, plus any advance left over.
 */
export function allocateFacility(bills = [], payments = []) {
  const sorted = [...bills].sort((a, b) => ((a.date || "") === (b.date || "") ? num(a.created_at) - num(b.created_at) : (a.date || "") < (b.date || "") ? -1 : 1));
  const paid = new Map(sorted.map((b) => [b.id, 0]));
  const amountOf = new Map(sorted.map((b) => [b.id, Math.max(0, num(b.amount))]));
  let pool = 0;
  payments.forEach((p) => {
    const amt = Math.max(0, num(p.amount));
    if (p.bill_id && paid.has(p.bill_id)) {
      const room = Math.max(0, amountOf.get(p.bill_id) - paid.get(p.bill_id));
      const apply = Math.min(room, amt);
      paid.set(p.bill_id, round2(paid.get(p.bill_id) + apply));
      pool += amt - apply;
    } else pool += amt;
  });
  const rows = sorted.map((b) => {
    const total = amountOf.get(b.id);
    const room = Math.max(0, round2(total - paid.get(b.id)));
    const take = Math.min(room, pool);
    pool = round2(pool - take);
    const p = round2(paid.get(b.id) + take);
    return { bill: b, total, paid: p, due: Math.max(0, round2(total - p)), state: p >= total - 0.004 ? "paid" : p > 0.004 ? "partial" : "unpaid" };
  });
  return { rows, credit: round2(pool) };
}

/**
 * Figures for every place and in total.
 * Each stat: { facility, billed, paid, due, credit, overdue_amount, overdue_count, rows, last_payment_date, next_due }.
 */
export function facilityStats({ facilities = [], bills = [], payments = [], today = "" }) {
  const billsBy = new Map();
  const paysBy = new Map();
  bills.forEach((b) => {
    if (!billsBy.has(b.facility_id)) billsBy.set(b.facility_id, []);
    billsBy.get(b.facility_id).push(b);
  });
  payments.forEach((p) => {
    if (!paysBy.has(p.facility_id)) paysBy.set(p.facility_id, []);
    paysBy.get(p.facility_id).push(p);
  });
  const ids = new Set([...facilities.map((f) => f.id), ...billsBy.keys(), ...paysBy.keys()]);
  const byId = new Map(facilities.map((f) => [f.id, f]));

  const stats = [...ids].map((id) => {
    const facility = byId.get(id) ?? { id, name: "(deleted place)", type: "other", missing: true };
    const fb = billsBy.get(id) ?? [];
    const fp = paysBy.get(id) ?? [];
    const { rows, credit } = allocateFacility(fb, fp);
    const withDue = rows.map((r) => {
      const due_date = r.bill.due_date || (r.bill.month ? dueDateFor(facility, r.bill.month) : r.bill.date || "");
      const overdue = r.due > 0.004 && !!today && !!due_date && due_date < today;
      return { ...r, due_date, overdue, days_overdue: overdue ? diffDays(due_date, today) : 0 };
    });
    const open = withDue.filter((r) => r.due > 0.004).sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
    return {
      id,
      facility,
      billed: round2(withDue.reduce((s, r) => s + r.total, 0)),
      paid: round2(fp.reduce((s, p) => s + Math.max(0, num(p.amount)), 0)),
      due: round2(withDue.reduce((s, r) => s + r.due, 0)),
      credit,
      overdue_amount: round2(withDue.filter((r) => r.overdue).reduce((s, r) => s + r.due, 0)),
      overdue_count: withDue.filter((r) => r.overdue).length,
      rows: withDue.slice().reverse(), // newest first
      bills_count: fb.length,
      last_payment_date: fp.reduce((m, p) => ((p.date || "") > m ? p.date || "" : m), ""),
      next_due: open[0]?.due_date ?? "",
    };
  });

  const byType = {};
  FACILITY_TYPES.forEach((t) => (byType[t.value] = { billed: 0, paid: 0, due: 0 }));
  stats.forEach((s) => {
    const t = byType[s.facility.type] ?? (byType[s.facility.type] = { billed: 0, paid: 0, due: 0 });
    t.billed = round2(t.billed + s.billed);
    t.paid = round2(t.paid + s.paid);
    t.due = round2(t.due + s.due);
  });
  const active = facilities.filter((f) => f.status !== "inactive");
  const totals = {
    billed: round2(stats.reduce((s, x) => s + x.billed, 0)),
    paid: round2(stats.reduce((s, x) => s + x.paid, 0)),
    due: round2(stats.reduce((s, x) => s + x.due, 0)),
    credit: round2(stats.reduce((s, x) => s + x.credit, 0)),
    overdue_amount: round2(stats.reduce((s, x) => s + x.overdue_amount, 0)),
    overdue_count: stats.reduce((s, x) => s + x.overdue_count, 0),
    monthly_fixed: round2(active.filter((f) => !isMeter(f)).reduce((s, f) => s + Math.max(0, num(f.monthly_amount)), 0)),
    byType,
  };
  return { stats, totals };
}

/** Active rent-type places that have no bill yet for `month` (and have started by then). */
export function missingMonthlyBills(facilities = [], bills = [], month) {
  return facilities.filter((f) => {
    if (f.status === "inactive" || isMeter(f)) return false;
    if (num(f.monthly_amount) <= 0) return false;
    if (f.start_date && monthOf(f.start_date) > month) return false;
    return !bills.some((b) => b.facility_id === f.id && b.month === month);
  });
}

/** The monthly rent bill document for a place (deterministic id, so generating twice never duplicates). */
export function monthlyBillDoc(facility, month, now = Date.now()) {
  return {
    id: `${facility.id}_${month}`,
    data: {
      facility_id: facility.id,
      kind: "rent",
      month,
      date: `${month}-01`,
      due_date: dueDateFor(facility, month),
      amount: round2(num(facility.monthly_amount)),
      note: "",
      created_at: now,
      updated_at: now,
    },
  };
}

/** Per-month totals for one place (amount, units, charges), oldest first, with change vs the month before. */
export function monthlySeries(bills = []) {
  const map = new Map();
  bills.forEach((b) => {
    const m = b.month || monthOf(b.date);
    if (!m) return;
    if (!map.has(m)) map.set(m, { month: m, amount: 0, units: 0, charges: 0, energy: 0, count: 0 });
    const r = map.get(m);
    const br = rechargeBreakdown(b);
    r.amount += br.amount;
    r.units += Math.max(0, num(b.units));
    r.charges += br.charges;
    r.energy += br.energy;
    r.count += 1;
  });
  const rows = [...map.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
  return rows.map((r, i) => ({
    ...r,
    amount: round2(r.amount),
    charges: round2(r.charges),
    energy: round2(r.energy),
    change: i > 0 ? round2(r.amount - rows[i - 1].amount) : null,
  }));
}

/** Rows for exporting everything to Excel / a sync file. */
export function exportRows({ facilities = [], bills = [], payments = [] }) {
  const name = new Map(facilities.map((f) => [f.id, f.name]));
  const type = new Map(facilities.map((f) => [f.id, FACILITY_TYPE_META[f.type]?.label ?? f.type]));
  return {
    Places: facilities.map((f) => ({ Name: f.name, Type: FACILITY_TYPE_META[f.type]?.label ?? f.type, Provider: f.provider ?? "", Phone: f.phone ?? "", "Monthly amount": f.monthly_amount ?? "", "Due day": f.due_day ?? "", Deposit: f.deposit ?? "", "Meter no": f.meter_no ?? "", Status: f.status ?? "active", Notes: f.notes ?? "" })),
    Bills: [...bills].sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1)).map((b) => ({ Date: b.date, Place: name.get(b.facility_id) ?? "", Type: type.get(b.facility_id) ?? "", Month: b.month ?? "", Amount: b.amount, "Demand charge": b.demand_charge ?? "", "Meter charge": b.meter_charge ?? "", Units: b.units ?? "", Source: b.source ?? "", "Paid by": b.paid_by ?? "", Note: b.note ?? "" })),
    Payments: [...payments].sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1)).map((p) => ({ Date: p.date, Place: name.get(p.facility_id) ?? "", Amount: p.amount, Method: p.method, Reference: p.reference ?? "", Notes: p.notes ?? "" })),
  };
}

/**
 * Reads rows from a spreadsheet / CSV exported from another app (Meterly, FactoryBill,
 * a notebook…) and turns them into electricity recharges. Column names are matched loosely:
 *   date | meter / place / name | amount / recharge | demand | meter charge | units | paid by | source | note
 * Returns { items: [{ date, placeName, amount, demand_charge, meter_charge, units, paid_by, source, note }], skipped: [{ row, reason }] }.
 */
export function parseRechargeRows(rows = []) {
  const items = [];
  const skipped = [];
  const norm = (k) => String(k).toLowerCase().replace(/[^a-z]/g, "");
  const pick = (row, ...names) => {
    for (const k of Object.keys(row)) if (names.includes(norm(k))) return row[k];
    return "";
  };
  const toISO = (v) => {
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    const s = String(v ?? "").trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); // 25/12/2026 (day first)
    if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
    return "";
  };
  rows.forEach((row, i) => {
    const date = toISO(pick(row, "date", "rechargedate", "paiddate"));
    const amount = num(String(pick(row, "amount", "recharge", "rechargeamount", "total", "taka")).replace(/[^0-9.\-]/g, ""));
    if (!date) return skipped.push({ row: i + 2, reason: "No valid date (use YYYY-MM-DD or DD/MM/YYYY)" });
    if (!(amount > 0)) return skipped.push({ row: i + 2, reason: "No amount" });
    items.push({
      row: i + 2,
      date,
      placeName: String(pick(row, "meter", "meterno", "meterid", "place", "name", "floor", "flat", "facility")).trim(),
      amount: round2(amount),
      demand_charge: num(pick(row, "demand", "demandcharge")),
      meter_charge: num(pick(row, "metercharge", "meterrent")),
      units: num(pick(row, "units", "kwh")),
      paid_by: String(pick(row, "paidby", "by")).trim(),
      source: /official/i.test(String(pick(row, "source"))) ? "official" : "local",
      note: String(pick(row, "note", "notes", "remarks")).trim(),
    });
  });
  return { items, skipped };
}

export { addDays };
