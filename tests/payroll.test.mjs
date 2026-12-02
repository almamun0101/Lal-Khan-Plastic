import test from "node:test";
import assert from "node:assert/strict";
import { attendanceStats, buildArrivals, computePayroll, dailyRate, lateMinutes, lateRanking, overtimeRate, staffSummary } from "../src/lib/payroll.js";

const settings = { overtime_rate: 300, salary_days_per_month: 30 };
const w = (id, extra = {}) => ({ id, name: id, salary_type: "monthly", salary_amount: 12000, joining_date: "2026-01-01", ...extra });
const log = (date, shift, w1, w2 = "") => ({ date, shift, worker1_id: w1, worker2_id: w2 });

test("daily rate: monthly ÷ 30, or per-day amount", () => {
  assert.equal(dailyRate(w("a"), settings), 400);
  assert.equal(dailyRate(w("a", { salary_type: "daily", salary_amount: 450 }), settings), 450);
  assert.equal(overtimeRate({}), 300);
  assert.equal(overtimeRate({ overtime_rate: 250 }), 250);
});

test("each date a worker is on duty = one present day", () => {
  const logs = [log("2026-03-01", "day", "a", "b"), log("2026-03-02", "night", "a"), log("2026-03-02", "night", "a", "c")];
  const p = computePayroll({ workers: [w("a"), w("b")], logs, settings, month: "2026-03" });
  const a = p.rows[0], b = p.rows[1];
  assert.equal(a.daysPresent, 2);
  assert.equal(a.otShifts, 0);
  assert.equal(a.earned, 800);
  assert.equal(b.daysPresent, 1);
});

test("same person as Worker 1 AND Worker 2 = 1 day + 1 overtime", () => {
  const logs = [log("2026-03-02", "night", "a", "a")];
  const a = computePayroll({ workers: [w("a")], logs, settings, month: "2026-03" }).rows[0];
  assert.equal(a.daysPresent, 1);
  assert.equal(a.otShifts, 1);
  assert.equal(a.basic, 400);
  assert.equal(a.otPay, 300);
  assert.equal(a.earned, 700);
  assert.deepEqual(a.days[0].doubled, ["night"]);
});

test("double slot on one shift + the other shift the same date = 2 overtime", () => {
  const logs = [log("2026-03-02", "day", "a", "a"), log("2026-03-02", "night", "a", "b")];
  const a = computePayroll({ workers: [w("a")], logs, settings, month: "2026-03" }).rows[0];
  assert.equal(a.daysPresent, 1);
  assert.equal(a.otShifts, 2);
  assert.equal(a.earned, 400 + 600);
});

test("double slot recorded in two entries of the same shift is not counted twice", () => {
  const logs = [log("2026-03-02", "day", "a", "a"), log("2026-03-02", "day", "a", "a")];
  const a = computePayroll({ workers: [w("a")], logs, settings, month: "2026-03" }).rows[0];
  assert.equal(a.otShifts, 1);
});

test("covering both shifts on one date = 1 day + 1 overtime", () => {
  const logs = [log("2026-03-05", "day", "a"), log("2026-03-05", "night", "a")];
  const a = computePayroll({ workers: [w("a")], logs, settings, month: "2026-03" }).rows[0];
  assert.equal(a.daysPresent, 1);
  assert.equal(a.otShifts, 1);
  assert.equal(a.basic, 400);
  assert.equal(a.otPay, 300);
  assert.equal(a.earned, 700);
});

test("days before the joining date are ignored", () => {
  const logs = [log("2026-02-27", "day", "a"), log("2026-03-02", "day", "a")];
  const a = computePayroll({ workers: [w("a", { joining_date: "2026-03-01" })], logs, settings, month: "2026-03" }).rows[0];
  assert.equal(a.daysPresent, 1);
});

test("advances reduce what is payable; salary payments too", () => {
  const logs = ["01", "02", "03", "04", "05"].map((d) => log(`2026-03-${d}`, "day", "a")); // 5 × 400 = 2000
  const pays = [{ worker_id: "a", type: "advance", amount: 500, date: "2026-03-03" }, { worker_id: "a", type: "salary", amount: 700, date: "2026-03-31" }];
  const a = computePayroll({ workers: [w("a")], logs, staffPayments: pays, settings, month: "2026-03" }).rows[0];
  assert.equal(a.earned, 2000);
  assert.equal(a.advances, 500);
  assert.equal(a.salaryPaid, 700);
  assert.equal(a.closing, 800);
});

test("over-advance is flagged and carries into the next month", () => {
  const logs = [log("2026-03-01", "day", "a"), log("2026-04-01", "day", "a")];
  const pays = [{ worker_id: "a", type: "advance", amount: 1000, date: "2026-03-02" }];
  const mar = computePayroll({ workers: [w("a")], logs, staffPayments: pays, settings, month: "2026-03" }).rows[0];
  assert.equal(mar.closing, -600);
  assert.equal(mar.overAdvance, 600);
  const apr = computePayroll({ workers: [w("a")], logs, staffPayments: pays, settings, month: "2026-04" }).rows[0];
  assert.equal(apr.opening, -600);
  assert.equal(apr.closing, -200);
});

test("staff summary: earned (profit) vs paid (cash)", () => {
  const logs = [log("2026-03-01", "day", "a"), log("2026-03-01", "night", "a")];
  const s = staffSummary({ workers: [w("a")], logs, staffPayments: [{ worker_id: "a", type: "advance", amount: 100, date: "2026-03-02" }], settings });
  assert.equal(s.earned, 700);
  assert.equal(s.paid, 100);
  assert.equal(s.balances[0].balance, 600);
  assert.deepEqual(s.earningsByDate, [{ date: "2026-03-01", amount: 700 }]);
});


// ---------------------------------------------------------------------------
// Arrival / lateness
// ---------------------------------------------------------------------------
const shiftSettings = { ...settings, day_shift_start: "09:00", night_shift_start: "21:00", late_grace_minutes: 10 };

test("lateMinutes: day shift, early and late", () => {
  assert.equal(lateMinutes("day", "09:25", shiftSettings), 25);
  assert.equal(lateMinutes("day", "08:50", shiftSettings), -10);
  assert.equal(lateMinutes("day", "09:00", shiftSettings), 0);
  assert.equal(lateMinutes("day", "", shiftSettings), null);
  assert.equal(lateMinutes("day", "99:99", shiftSettings), null);
});

test("lateMinutes: night shift crossing midnight", () => {
  assert.equal(lateMinutes("night", "21:30", shiftSettings), 30);
  assert.equal(lateMinutes("night", "20:45", shiftSettings), -15);
  assert.equal(lateMinutes("night", "00:30", shiftSettings), 210);
});

test("attendanceStats counts late only beyond the grace period", () => {
  const logs = [
    { id: "1", date: "2026-03-01", shift: "day", worker1_id: "a", worker1_in: "09:05", worker2_id: "b", worker2_in: "09:40" },
    { id: "2", date: "2026-03-02", shift: "day", worker1_id: "a", worker1_in: "09:30", worker2_id: "b", worker2_in: "08:55" },
    { id: "3", date: "2026-03-03", shift: "day", worker1_id: "a", worker2_id: "b" }, // no time recorded
  ];
  const arr = buildArrivals(logs, shiftSettings);
  const a = attendanceStats(arr.get("a"), shiftSettings);
  assert.equal(a.recorded, 2);
  assert.equal(a.late, 1);
  assert.equal(a.avgLate, 30);
  assert.equal(a.onTimePct, 50);
  const rank = lateRanking({ workers: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }], logs, settings: shiftSettings });
  assert.equal(rank[0].worker.id, "b"); // a and b are each late once, but b by 40 min vs 30 min
});

test("same person in both slots: earliest recorded arrival is used once", () => {
  const logs = [{ id: "1", date: "2026-03-01", shift: "day", worker1_id: "a", worker1_in: "09:20", worker2_id: "a", worker2_in: "09:05" }];
  const arr = buildArrivals(logs, shiftSettings).get("a");
  assert.equal(arr.length, 1);
  assert.equal(arr[0].mins, 5);
});
