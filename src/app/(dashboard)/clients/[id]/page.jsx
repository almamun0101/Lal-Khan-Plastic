"use client";
import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Plus, Wallet, Pencil, Printer, FileSpreadsheet, Package, ShoppingCart, Truck, Ban, ChevronDown, Search } from "lucide-react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { useData } from "@/contexts/DataContext";
import { useSettings } from "@/contexts/SettingsContext";
import { clientLedger } from "@/lib/finance";
import { clientHighlights, clientProducts, clientStory } from "@/lib/client-story";
import { deleteDocById, errorMessage, logActivity, notifySaved } from "@/lib/firestore-service";
import { formatCurrency, formatDate } from "@/lib/utils";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Segmented } from "@/components/ui/Segmented";
import { Badge } from "@/components/ui/Badge";
import { StatCard } from "@/components/ui/StatCard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { OrdersTable, PaymentsTable } from "@/components/business/Tables";
import { MethodBadge } from "@/components/business/badges";
import { OrderFormModal } from "@/components/business/OrderFormModal";
import { PaymentFormModal } from "@/components/business/PaymentFormModal";
import { ClientFormModal } from "@/components/business/ClientFormModal";

export default function ClientDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { settings } = useSettings();
  const { data, biz, loading, clientById } = useData();
  const cur = settings.currency;
  const [orderModal, setOrderModal] = useState(false);
  const [payModal, setPayModal] = useState({ open: false, payment: null });
  const [editModal, setEditModal] = useState(false);
  const [delPay, setDelPay] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("products");
  const [storyFilter, setStoryFilter] = useState("all");
  const [productSearch, setProductSearch] = useState("");
  const [openProduct, setOpenProduct] = useState("");

  const client = clientById.get(id);
  const stat = biz.clientStats.find((c) => c.id === id);
  const orderRows = useMemo(() => biz.orderRows.filter((r) => r.client.id === id).sort((a, b) => ((a.order.order_date ?? "") < (b.order.order_date ?? "") ? 1 : -1)), [biz.orderRows, id]);
  const payments = useMemo(() => data.payments.filter((p) => p.client_id === id), [data.payments, id]);
  const ledger = useMemo(() => clientLedger(data.sales_orders.filter((o) => o.client_id === id), payments), [data.sales_orders, payments, id]);
  const clientOrders = useMemo(() => data.sales_orders.filter((o) => o.client_id === id), [data.sales_orders, id]);
  const products = useMemo(() => clientProducts(clientOrders), [clientOrders]);
  const highlights = useMemo(() => clientHighlights(clientOrders, products), [clientOrders, products]);
  const story = useMemo(() => clientStory(clientOrders, payments), [clientOrders, payments]);
  const orderById = useMemo(() => new Map(data.sales_orders.map((o) => [o.id, o])), [data.sales_orders]);

  if (loading) return <p className="text-sm text-steel-400">Loading client…</p>;
  if (!client || !stat) {
    return (
      <div className="space-y-4">
        <Button variant="secondary" onClick={() => router.push("/clients")}><ArrowLeft className="h-4 w-4" /> Back</Button>
        <p className="text-sm text-steel-400">Client not found.</p>
      </div>
    );
  }

  async function removePayment() {
    setBusy(true);
    try {
      notifySaved(await deleteDocById("payments", delPay.id), "Payment deleted");
      logActivity("deleted", "payment", `${client.name}: ${formatCurrency(delPay.amount, cur)} on ${delPay.date}`);
      setDelPay(null);
    } catch (e) {
      toast.error(errorMessage(e, "Could not delete the payment"));
    } finally {
      setBusy(false);
    }
  }

  function exportStatement() {
    const rows = ledger.map((e) => ({ Date: e.date, Type: e.kind === "order" ? "Order" : "Payment", Reference: e.ref, Method: e.method ?? "", Billed: e.debit || "", Paid: e.credit || "", Balance: e.balance }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Statement");
    XLSX.writeFile(wb, `statement_${client.name.replace(/\W+/g, "-")}.xlsx`);
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" onClick={() => router.push("/clients")} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button>
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-steel-800 dark:text-steel-50">{client.name}</h1>
          <p className="text-sm text-steel-500">{[client.phone, client.email, client.address].filter(Boolean).join(" · ") || "No contact details yet"}</p>
        </div>
        {client.status === "inactive" && <Badge>Inactive</Badge>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEditModal(true)}><Pencil className="h-4 w-4" /> Edit</Button>
          <Button variant="secondary" size="sm" onClick={() => { setTab("statement"); setTimeout(() => window.print(), 60); }}><Printer className="h-4 w-4" /> Print statement</Button>
          <Button variant="secondary" size="sm" onClick={exportStatement}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
          <Button size="sm" onClick={() => setPayModal({ open: true, payment: null })}><Wallet className="h-4 w-4" /> Record payment</Button>
          <Button size="sm" onClick={() => setOrderModal(true)}><Plus className="h-4 w-4" /> New order</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 no-print">
        <StatCard label="Total billed" value={formatCurrency(stat.billed, cur)} sub={`${stat.orders_count} orders`} tone="blue" />
        <StatCard label="Total paid" value={formatCurrency(stat.received, cur)} sub={`${stat.payments_count} payments`} tone="green" valueTone="green" />
        <StatCard label="Due now" value={formatCurrency(stat.due, cur)} tone="red" valueTone={stat.due > 0.004 ? "red" : "default"} sub={stat.overdue_count ? `${formatCurrency(stat.overdue_amount, cur)} overdue` : "Nothing overdue"} />
        <StatCard label="Advance held" value={formatCurrency(stat.credit, cur)} tone="amber" hint="Paid beyond current bills; used on next orders." />
        <StatCard label="Credit limit" value={client.credit_limit > 0 ? formatCurrency(client.credit_limit, cur) : "None"} tone={stat.over_limit ? "red" : "gray"} valueTone={stat.over_limit ? "red" : "default"} sub={stat.over_limit ? "Over the limit" : undefined} />
      </div>

      <div className="no-print">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "products", label: `Products (${products.length})` },
            { value: "story", label: `Story (${story.length})` },
            { value: "orders", label: `Orders (${orderRows.length})` },
            { value: "payments", label: `Payments (${payments.length})` },
            { value: "statement", label: "Statement" },
          ]}
        />
      </div>

      {tab === "products" && (
        <ProductsPanel products={products} highlights={highlights} cur={cur} search={productSearch} setSearch={setProductSearch} openKey={openProduct} setOpenKey={setOpenProduct} />
      )}

      {tab === "story" && <StoryPanel story={story} filter={storyFilter} setFilter={setStoryFilter} highlights={highlights} cur={cur} />}

      {tab === "orders" && (
        <Card className="no-print">
          <CardHeader><CardTitle>Orders</CardTitle></CardHeader>
          <CardBody className="table-scroll p-0"><OrdersTable rows={orderRows} showClient={false} empty="No orders for this client yet." /></CardBody>
        </Card>
      )}

      {tab === "payments" && (
        <Card className="no-print">
          <CardHeader><CardTitle>Payment history</CardTitle></CardHeader>
          <CardBody className="table-scroll p-0">
            <PaymentsTable payments={payments} clientById={clientById} orderById={orderById} showClient={false} onEdit={(p) => setPayModal({ open: true, payment: p })} onDelete={setDelPay} />
          </CardBody>
        </Card>
      )}

      {/* The statement is the printable part. It stays in the page (hidden) on other tabs so Print always works. */}
      <div id="print-area" className={tab === "statement" ? "space-y-6" : "hidden space-y-6 print:block"}>
        <div className="hidden print:block">
          <h2 className="text-xl font-bold">{settings.factory_name}: Statement for {client.name}</h2>
          <p className="text-sm">{settings.business_phone} {settings.business_address}</p>
          <p className="text-sm">Due now: {formatCurrency(stat.due, cur)}</p>
        </div>

        <Card>
          <CardHeader><CardTitle>Account statement</CardTitle><span className="text-xs text-steel-400">Positive balance = client owes you</span></CardHeader>
          <CardBody className="table-scroll p-0">
            <table className="w-full text-sm">
              <thead className="bg-steel-50 text-left text-xs uppercase tracking-wide text-steel-400 dark:bg-steel-900">
                <tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Details</th><th className="px-4 py-3 text-right">Billed</th><th className="px-4 py-3 text-right">Paid</th><th className="px-4 py-3 text-right">Balance</th></tr>
              </thead>
              <tbody>
                {ledger.map((e) => (
                  <tr key={`${e.kind}-${e.id}`} className="border-t border-steel-100 dark:border-steel-700">
                    <td className="whitespace-nowrap px-4 py-2.5">{formatDate(e.date)}</td>
                    <td className="px-4 py-2.5">{e.kind === "order" ? <>Order <span className="font-mono text-xs">{e.ref}</span></> : <span className="flex items-center gap-2">Payment <MethodBadge method={e.method} /> {e.ref && <span className="text-xs text-steel-400">{e.ref}</span>}</span>}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{e.debit ? formatCurrency(e.debit, cur) : ""}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-ok">{e.credit ? formatCurrency(e.credit, cur) : ""}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">{formatCurrency(e.balance, cur)}</td>
                  </tr>
                ))}
                {ledger.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-steel-400">No activity yet.</td></tr>}
              </tbody>
            </table>
          </CardBody>
        </Card>
      </div>

      <OrderFormModal open={orderModal} onClose={() => setOrderModal(false)} clientId={id} />
      <PaymentFormModal open={payModal.open} payment={payModal.payment} clientId={id} onClose={() => setPayModal({ open: false, payment: null })} />
      <ClientFormModal open={editModal} client={client} onClose={() => setEditModal(false)} />
      <ConfirmDialog target={delPay} title="Delete payment?" busy={busy} onCancel={() => setDelPay(null)} onConfirm={removePayment}>
        This removes the payment of {delPay ? formatCurrency(delPay.amount, cur) : ""} and increases what the client owes. This can't be undone.
      </ConfirmDialog>
    </div>
  );
}

const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (iso) => {
  const [y, m] = String(iso || "").split("-").map(Number);
  return y && m ? `${MONTHS_LONG[m - 1]} ${y}` : "No date";
};
const fmtQty = (n) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** Everything this client has bought, one card per product. */
function ProductsPanel({ products, highlights, cur, search, setSearch, openKey, setOpenKey }) {
  const q = search.trim().toLowerCase();
  const shown = q ? products.filter((p) => p.name.toLowerCase().includes(q) || p.history.some((h) => h.customization.toLowerCase().includes(q))) : products;
  const pending = products.reduce((s, p) => s + p.pending, 0);
  return (
    <div className="no-print space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Different products" value={highlights.productCount} icon={Package} tone="blue" />
        <StatCard label="Pieces ordered" value={fmtQty(highlights.totalPieces)} tone="blue" />
        <StatCard label="Still to deliver" value={fmtQty(pending)} tone={pending > 0 ? "amber" : "green"} valueTone={pending > 0 ? "default" : "green"} />
        <StatCard label="Most bought" value={highlights.topProduct?.name ?? "—"} sub={highlights.topProduct ? `${formatCurrency(highlights.topProduct.value, cur)} so far` : undefined} tone="gray" />
      </div>

      {products.length > 0 && (
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" />
          <Input className="pl-9" placeholder="Search a product or note…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      )}

      {products.length === 0 ? (
        <Card><CardBody className="py-10 text-center text-sm text-steel-400">This client hasn't ordered anything yet. Use "New order" to add products.</CardBody></Card>
      ) : shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-steel-400">No product matches "{search}".</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => {
            const open = openKey === p.key;
            const pct = p.ordered > 0 ? Math.min(100, (p.delivered / p.ordered) * 100) : 0;
            const priceChanged = p.maxPrice - p.minPrice > 0.004;
            return (
              <Card key={p.key} className="flex flex-col">
                <CardBody className="flex flex-1 flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 font-display text-base font-semibold text-steel-800 dark:text-steel-50">{p.name}</h3>
                    <Badge tone={p.pending > 0 ? "amber" : "green"}>{p.pending > 0 ? `${fmtQty(p.pending)} pending` : "All delivered"}</Badge>
                  </div>
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Ordered</p>
                      <p className="font-mono text-2xl font-bold">{fmtQty(p.ordered)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Value</p>
                      <p className="font-mono text-lg font-semibold text-instrument-600 dark:text-gauge-300">{formatCurrency(p.value, cur)}</p>
                    </div>
                  </div>
                  <div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-steel-100 dark:bg-steel-700"><div className="h-full rounded-full bg-ok" style={{ width: `${pct}%` }} /></div>
                    <p className="mt-1 text-xs text-steel-500">{fmtQty(p.delivered)} of {fmtQty(p.ordered)} delivered</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-steel-500">
                    <dt>Orders</dt><dd className="text-right font-mono text-steel-700 dark:text-steel-200">{p.ordersCount}</dd>
                    <dt>Price per piece</dt><dd className="text-right font-mono text-steel-700 dark:text-steel-200">{priceChanged ? `${formatCurrency(p.minPrice, cur)} – ${formatCurrency(p.maxPrice, cur)}` : formatCurrency(p.lastPrice, cur)}</dd>
                    {priceChanged && <><dt>Latest price</dt><dd className="text-right font-mono text-steel-700 dark:text-steel-200">{formatCurrency(p.lastPrice, cur)}</dd></>}
                    <dt>Last ordered</dt><dd className="text-right text-steel-700 dark:text-steel-200">{formatDate(p.lastDate)}</dd>
                  </dl>
                  <button type="button" onClick={() => setOpenKey(open ? "" : p.key)} className="mt-auto flex items-center justify-between gap-2 border-t border-steel-100 pt-3 text-xs font-semibold text-instrument-600 dark:border-steel-700 dark:text-gauge-300" aria-expanded={open}>
                    <span>Order history ({p.history.length})</span>
                    <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
                  </button>
                  {open && (
                    <ul className="-mt-1 divide-y divide-steel-100 text-xs dark:divide-steel-700">
                      {p.history.map((h, i) => (
                        <li key={`${h.order_id}-${i}`} className="py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span><Link href={`/orders/${h.order_id}`} className="font-mono font-semibold text-instrument-600 hover:underline dark:text-gauge-300">{h.order_no ?? "Order"}</Link> <span className="text-steel-400">· {formatDate(h.date)}</span></span>
                            <span className="font-mono">{fmtQty(h.qty)} × {formatCurrency(h.unit_price, cur)}</span>
                          </div>
                          <p className="mt-0.5 text-steel-400">{fmtQty(h.delivered)} delivered{h.customization ? ` · ${h.customization}` : ""}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

const STORY_ICON = {
  order: { Icon: ShoppingCart, dot: "bg-instrument-600 text-white" },
  payment: { Icon: Wallet, dot: "bg-ok text-white" },
  delivery: { Icon: Truck, dot: "bg-purple-600 text-white" },
  cancelled: { Icon: Ban, dot: "bg-danger text-white" },
};

/** The client's account as a dated timeline: orders, deliveries and payments. */
function StoryPanel({ story, filter, setFilter, highlights, cur }) {
  const events = filter === "all" ? story : story.filter((e) => (filter === "orders" ? e.kind === "order" || e.kind === "cancelled" : filter === "payments" ? e.kind === "payment" : e.kind === "delivery"));
  const groups = [];
  events.forEach((e) => {
    const label = monthLabel(e.date);
    const g = groups[groups.length - 1];
    if (g && g.label === label) g.events.push(e);
    else groups.push({ label, events: [e] });
  });
  return (
    <div className="no-print space-y-4">
      <Card>
        <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-steel-600 dark:text-steel-300">
            {highlights.firstOrder ? <>Customer since <strong>{formatDate(highlights.firstOrder)}</strong> · <strong>{highlights.ordersCount}</strong> {highlights.ordersCount === 1 ? "order" : "orders"}{highlights.topProduct ? <> · mostly buys <strong>{highlights.topProduct.name}</strong></> : null}</> : "No orders yet. Everything that happens on this account will appear here."}
          </p>
          <Segmented value={filter} onChange={setFilter} options={[{ value: "all", label: "Everything" }, { value: "orders", label: "Orders" }, { value: "payments", label: "Payments" }, { value: "delivery", label: "Deliveries" }]} />
        </CardBody>
      </Card>

      {events.length === 0 ? (
        <Card><CardBody className="py-10 text-center text-sm text-steel-400">Nothing to show here yet.</CardBody></Card>
      ) : (
        groups.map((g) => (
          <section key={g.label}>
            <h3 className="mb-3 font-display text-sm font-semibold uppercase tracking-wide text-steel-400">{g.label}</h3>
            <ol className="relative space-y-4 border-l-2 border-steel-200 pl-6 dark:border-steel-700">
              {g.events.map((e) => {
                const { Icon, dot } = STORY_ICON[e.kind] ?? STORY_ICON.order;
                return (
                  <li key={e.id} className="relative">
                    <span className={`absolute -left-[2.15rem] top-0.5 flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-steel-50 dark:ring-steel-950 ${e.cancelled ? "bg-steel-400 text-white" : dot}`}><Icon className="h-3.5 w-3.5" /></span>
                    <div className="rounded-xl border border-steel-200 bg-white p-3 shadow-sm dark:border-steel-700 dark:bg-steel-800 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">
                            {e.order_id ? <Link href={`/orders/${e.order_id}`} className="hover:underline">{e.title}</Link> : e.title}
                            {e.cancelled && <Badge tone="red" className="ml-2">Cancelled</Badge>}
                          </p>
                          <p className="text-xs text-steel-400">{formatDate(e.date)}</p>
                        </div>
                        {e.amount != null && (
                          <p className={`font-mono text-sm font-bold ${e.kind === "payment" ? "text-ok" : e.cancelled ? "text-steel-400 line-through" : ""}`}>
                            {e.kind === "payment" ? "+" : ""}{formatCurrency(e.amount, cur)}
                          </p>
                        )}
                      </div>
                      {e.kind === "order" && e.items?.length > 0 && (
                        <ul className="mt-2 space-y-1 text-sm">
                          {e.items.map((i, idx) => (
                            <li key={idx} className="flex flex-wrap items-baseline justify-between gap-x-3">
                              <span><span className="font-medium">{i.name}</span>{i.customization && <span className="text-xs text-steel-400"> · {i.customization}</span>}</span>
                              <span className="font-mono text-xs text-steel-500">{fmtQty(i.qty)} × {formatCurrency(i.unit_price, cur)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {e.kind === "payment" && (
                        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-steel-500"><MethodBadge method={e.method} />{e.reference && <span>Ref {e.reference}</span>}{e.note && <span>{e.note}</span>}</p>
                      )}
                      {e.kind === "delivery" && (e.courier || e.tracking_id) && (
                        <p className="mt-1.5 text-xs text-steel-500">{[e.courier, e.tracking_id && `Tracking ${e.tracking_id}`].filter(Boolean).join(" · ")}</p>
                      )}
                      {e.kind === "order" && e.note && <p className="mt-1.5 text-xs italic text-steel-400">{e.note}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
    </div>
  );
}
