// =============================================================================
// client-story.js — what one client has bought, and the dated story of their account.
// Pure functions (no Firebase). Cancelled orders are left out of the product totals
// and shown in the story as a "cancelled" event, matching finance.js.
// =============================================================================
import { isCancelled, normalizeOrder, orderTotal } from "./finance.js";
import { round2, toISODate } from "./utils.js";

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const productKey = (item) => (item.product_id ? `p:${item.product_id}` : `n:${String(item.name ?? "").trim().toLowerCase()}`);
const byDateAsc = (a, b) => ((a.order_date || "") === (b.order_date || "") ? num(a.created_at) - num(b.created_at) : (a.order_date || "") < (b.order_date || "") ? -1 : 1);

/**
 * Every product a client has ordered, with totals across all their orders.
 * Sorted by value (biggest first). `history` lists each order line, newest first.
 */
export function clientProducts(orders = []) {
  const map = new Map();
  [...orders]
    .filter((o) => !isCancelled(o))
    .sort(byDateAsc)
    .forEach((raw) => {
      const o = normalizeOrder(raw);
      o.items.forEach((item) => {
        if (!item.name && !item.product_id) return;
        const key = productKey(item);
        if (!map.has(key)) {
          map.set(key, { key, product_id: item.product_id, name: item.name, ordered: 0, delivered: 0, value: 0, cost: 0, orderIds: new Set(), firstDate: o.order_date || "", lastDate: o.order_date || "", lastPrice: 0, minPrice: Infinity, maxPrice: 0, history: [] });
        }
        const p = map.get(key);
        p.name = item.name || p.name; // latest name wins
        p.ordered += item.qty;
        p.delivered += item.delivered_qty;
        p.value += item.qty * item.unit_price;
        p.cost += item.qty * item.unit_cost;
        p.orderIds.add(o.id);
        p.lastDate = o.order_date || p.lastDate;
        p.lastPrice = item.unit_price;
        p.minPrice = Math.min(p.minPrice, item.unit_price);
        p.maxPrice = Math.max(p.maxPrice, item.unit_price);
        p.history.push({ order_id: o.id, order_no: o.order_no, date: o.order_date || "", qty: item.qty, delivered: item.delivered_qty, unit_price: item.unit_price, customization: item.customization || "" });
      });
    });
  return [...map.values()]
    .map((p) => ({
      ...p,
      pending: Math.max(0, p.ordered - p.delivered),
      value: round2(p.value),
      cost: round2(p.cost),
      avgPrice: p.ordered > 0 ? round2(p.value / p.ordered) : 0,
      minPrice: Number.isFinite(p.minPrice) ? p.minPrice : 0,
      ordersCount: p.orderIds.size,
      history: p.history.reverse(),
    }))
    .sort((a, b) => b.value - a.value || String(a.name).localeCompare(String(b.name)));
}

/**
 * The dated story of a client: orders placed, deliveries, payments, cancellations.
 * Newest first. Each event: { id, kind, date, ts, title, amount?, items?, method?, ... }.
 */
export function clientStory(orders = [], payments = []) {
  const events = [];
  const orderById = new Map(orders.map((o) => [o.id, o]));
  orders.forEach((raw) => {
    const o = normalizeOrder(raw);
    const total = orderTotal(o);
    const cancelled = isCancelled(o);
    events.push({
      id: `o-${o.id}`,
      kind: "order",
      date: o.order_date || "",
      ts: num(o.created_at),
      order_id: o.id,
      order_no: o.order_no,
      title: `Order ${o.order_no ?? ""} placed`.replace("  ", " "),
      amount: total,
      cancelled,
      items: o.items.map((i) => ({ name: i.name, qty: i.qty, unit_price: i.unit_price, customization: i.customization })),
      note: o.notes || "",
    });
    const ordered = o.items.reduce((s, i) => s + i.qty, 0);
    const delivered = o.items.reduce((s, i) => s + i.delivered_qty, 0);
    if (!cancelled && delivered > 0 && o.delivery_date) {
      const full = ordered > 0 && delivered >= ordered;
      events.push({
        id: `d-${o.id}`,
        kind: "delivery",
        date: o.delivery_date,
        ts: num(o.updated_at),
        order_id: o.id,
        order_no: o.order_no,
        title: full ? `Order ${o.order_no ?? ""} delivered` : `Order ${o.order_no ?? ""} partly delivered (${delivered} of ${ordered})`,
        courier: o.courier || "",
        tracking_id: o.tracking_id || "",
      });
    }
    if (cancelled) {
      const at = num(o.updated_at);
      events.push({ id: `c-${o.id}`, kind: "cancelled", date: at ? toISODate(new Date(at)) : o.order_date || "", ts: at, order_id: o.id, order_no: o.order_no, title: `Order ${o.order_no ?? ""} cancelled` });
    }
  });
  payments.forEach((p) => {
    const order = p.order_id ? orderById.get(p.order_id) : null;
    events.push({
      id: `p-${p.id}`,
      kind: "payment",
      date: p.date || "",
      ts: num(p.created_at),
      order_id: order?.id ?? "",
      order_no: order?.order_no ?? "",
      title: order ? `Paid towards order ${order.order_no}` : "Payment on account",
      amount: Math.max(0, num(p.amount)),
      method: p.method,
      reference: p.reference || "",
      note: p.notes || "",
    });
  });
  return events.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.ts - a.ts));
}

/** One-line facts for the top of the story. */
export function clientHighlights(orders = [], products = []) {
  const active = orders.filter((o) => !isCancelled(o));
  const dates = active.map((o) => o.order_date).filter(Boolean).sort();
  return {
    firstOrder: dates[0] ?? "",
    lastOrder: dates[dates.length - 1] ?? "",
    ordersCount: active.length,
    topProduct: products[0] ?? null,
    productCount: products.length,
    totalPieces: products.reduce((s, p) => s + p.ordered, 0),
  };
}
