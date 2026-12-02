import test from "node:test";
import assert from "node:assert/strict";
import { addMonths, allocateFacility, dueDateFor, facilityStats, missingMonthlyBills, monthlyBillDoc, monthlySeries, parseRechargeRows, rechargeBreakdown } from "../src/lib/facilities.js";

const fac = { id: "f1", name: "Factory", type: "factory_rent", monthly_amount: 50000, due_day: 5, start_date: "2026-01-10" };
const bill = (id, month, amount, extra = {}) => ({ id, facility_id: "f1", month, date: `${month}-01`, amount, created_at: 1, ...extra });

test("addMonths and due dates", () => {
  assert.equal(addMonths("2026-11", 1), "2026-12");
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.equal(dueDateFor(fac, "2026-03"), "2026-03-05");
  assert.equal(dueDateFor({ due_day: 31 }, "2026-02"), "2026-02-28");
  assert.equal(dueDateFor({}, "2026-02"), "2026-02-01");
});

test("a payment tied to a bill pays that bill, the rest pays the oldest first", () => {
  const bills = [bill("b1", "2026-01", 1000), bill("b2", "2026-02", 1000), bill("b3", "2026-03", 1000)];
  const a = allocateFacility(bills, [{ amount: 1000, bill_id: "b3" }, { amount: 1500 }]);
  const by = Object.fromEntries(a.rows.map((r) => [r.bill.id, r]));
  assert.equal(by.b3.state, "paid");
  assert.equal(by.b1.state, "paid");
  assert.equal(by.b2.paid, 500);
  assert.equal(by.b2.state, "partial");
  assert.equal(a.credit, 0);
});

test("overpaying becomes an advance", () => {
  const a = allocateFacility([bill("b1", "2026-01", 1000)], [{ amount: 1800, bill_id: "b1" }]);
  assert.equal(a.rows[0].due, 0);
  assert.equal(a.credit, 800);
});

test("stats: due, overdue and totals", () => {
  const { stats, totals } = facilityStats({ facilities: [fac], bills: [bill("b1", "2026-01", 50000), bill("b2", "2026-02", 50000)], payments: [{ facility_id: "f1", amount: 60000, date: "2026-02-03" }], today: "2026-03-01" });
  const s = stats[0];
  assert.equal(s.billed, 100000);
  assert.equal(s.paid, 60000);
  assert.equal(s.due, 40000);
  assert.equal(s.overdue_amount, 40000); // Feb rent was due on the 5th of February
  assert.equal(s.next_due, "2026-02-05");
  assert.equal(totals.due, 40000);
  assert.equal(totals.monthly_fixed, 50000);
  assert.equal(totals.byType.factory_rent.billed, 100000);
});

test("missing monthly bills respects start date, inactive places and meters", () => {
  const places = [fac, { id: "f2", type: "godown", monthly_amount: 8000 }, { id: "f3", type: "godown", monthly_amount: 5000, status: "inactive" }, { id: "m1", type: "electricity" }];
  assert.deepEqual(missingMonthlyBills(places, [], "2026-03").map((f) => f.id), ["f1", "f2"]);
  assert.deepEqual(missingMonthlyBills(places, [], "2025-12").map((f) => f.id), ["f2"]); // factory starts January 2026
  assert.deepEqual(missingMonthlyBills(places, [bill("x", "2026-03", 1)], "2026-03").map((f) => f.id), ["f2"]);
  const doc = monthlyBillDoc(fac, "2026-03", 5);
  assert.equal(doc.id, "f1_2026-03");
  assert.equal(doc.data.due_date, "2026-03-05");
  assert.equal(doc.data.amount, 50000);
});

test("recharge breakdown and monthly series with change vs last month", () => {
  assert.deepEqual(rechargeBreakdown({ amount: 5000, demand_charge: 250, meter_charge: 250 }), { amount: 5000, demand: 250, meter: 250, charges: 500, energy: 4500 });
  const s = monthlySeries([{ month: "2026-01", amount: 3000, units: 200 }, { month: "2026-02", amount: 2000, units: 150 }, { month: "2026-02", amount: 1000, units: 50 }]);
  assert.equal(s.length, 2);
  assert.equal(s[1].amount, 3000);
  assert.equal(s[1].units, 200);
  assert.equal(s[1].change, 0);
  assert.equal(s[0].change, null);
});

test("parseRechargeRows: loose columns, two date styles, skips bad rows", () => {
  const { items, skipped } = parseRechargeRows([
    { Date: "2026-03-05", Meter: "Floor 1", "Recharge Amount": "৳5,000", Demand: 250, "Meter Charge": 250, "Paid By": "Rahim", Source: "Official" },
    { date: "07/03/2026", name: "Floor 2", amount: 2000 },
    { date: "", amount: 100 },
    { date: "2026-03-09", amount: 0 },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].amount, 5000);
  assert.equal(items[0].source, "official");
  assert.equal(items[0].placeName, "Floor 1");
  assert.equal(items[1].date, "2026-03-07");
  assert.equal(skipped.length, 2);
});

import { buildAlerts, buildSeries, computeBusiness } from "../src/lib/finance.js";

test("rent and electricity flow into profit (when billed) and cash (when paid)", () => {
  const facilities = [{ id: "f1", name: "Factory", type: "factory_rent", monthly_amount: 1000, due_day: 5 }];
  const facilityBills = [{ id: "b1", facility_id: "f1", month: "2026-03", date: "2026-03-01", amount: 1000, created_at: 1 }, { id: "b2", facility_id: "f1", month: "2026-04", date: "2026-04-01", amount: 1000, created_at: 2 }];
  const facilityPayments = [{ id: "p1", facility_id: "f1", amount: 1000, date: "2026-03-06" }];
  const base = computeBusiness({ settings: { opening_balance: 5000 }, today: "2026-04-20" });
  const biz = computeBusiness({ facilities, facilityBills, facilityPayments, settings: { opening_balance: 5000 }, today: "2026-04-20" });
  assert.equal(biz.facilityBilled, 2000);
  assert.equal(biz.facilityPaid, 1000);
  assert.equal(biz.facilityDue, 1000);
  assert.equal(biz.netProfit, base.netProfit - 2000); // costs count when billed
  assert.equal(biz.availableCash, base.availableCash - 1000); // cash leaves when paid
  assert.equal(biz.moneySpent, base.moneySpent + 1000);
  assert.ok(buildAlerts(biz, {}, "2026-04-20").some((a) => a.id === "facility-overdue")); // April rent was due on the 5th

  const series = buildSeries({ facilityBills, facilityPayments, today: "2026-04-20", period: "monthly", count: 3 });
  const mar = series.find((r) => r.key === "2026-03");
  assert.equal(mar.facilityCost, 1000);
  assert.equal(mar.facilityPaid, 1000);
  assert.equal(mar.profit, -1000);
  assert.equal(mar.net, -1000);
});
