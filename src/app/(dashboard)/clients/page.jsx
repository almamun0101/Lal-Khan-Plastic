"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Search, Pencil, Trash2, UserRound, LayoutGrid, Rows3, ArrowRight, Package } from "lucide-react";
import { toast } from "sonner";
import { useData } from "@/contexts/DataContext";
import { useSettings } from "@/contexts/SettingsContext";
import { deleteDocById, errorMessage, logActivity, notifySaved } from "@/lib/firestore-service";
import { formatCurrency, formatDate } from "@/lib/utils";
import { clientProducts } from "@/lib/client-story";
import { Card, CardBody } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Segmented } from "@/components/ui/Segmented";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ClientFormModal } from "@/components/business/ClientFormModal";

export default function ClientsPage() {
  const { settings } = useSettings();
  const { biz, data, loading } = useData();
  const cur = settings.currency;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState("cards");
  const [modal, setModal] = useState({ open: false, client: null });
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return biz.clientStats
      .filter((c) => !c.client.missing)
      .filter((c) => {
        if (filter === "due" && c.due <= 0.004) return false;
        if (filter === "overdue" && c.overdue_count === 0) return false;
        if (filter === "clear" && c.due > 0.004) return false;
        if (s && ![c.client.name, c.client.phone, c.client.email].join(" ").toLowerCase().includes(s)) return false;
        return true;
      })
      .sort((a, b) => b.due - a.due || String(a.client.name).localeCompare(String(b.client.name)));
  }, [biz.clientStats, search, filter]);

  // What each client has bought: top products by quantity, for the card chips.
  const productsByClient = useMemo(() => {
    const byClient = new Map();
    data.sales_orders.forEach((o) => {
      if (!byClient.has(o.client_id)) byClient.set(o.client_id, []);
      byClient.get(o.client_id).push(o);
    });
    const out = new Map();
    byClient.forEach((list, id) => out.set(id, clientProducts(list)));
    return out;
  }, [data.sales_orders]);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      notifySaved(await deleteDocById("clients", deleting.id), "Client deleted");
      logActivity("deleted", "client", deleting.name);
      setDeleting(null);
    } catch (e) {
      toast.error(errorMessage(e, "Could not delete the client"));
    } finally {
      setBusy(false);
    }
  }
  const hasActivity = (c) => c.orders_count + c.cancelled_count + c.payments_count > 0;

  return (
    <div className="space-y-4">
      <PageHeader title="Clients" description="Every client has their own account with orders, payments and what they owe." actions={<Button onClick={() => setModal({ open: true, client: null })}><Plus className="h-4 w-4" /> Add Client</Button>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Clients" value={data.clients.length} icon={UserRound} tone="blue" />
        <StatCard label="Total billed" value={formatCurrency(biz.salesTotal, cur)} tone="blue" />
        <StatCard label="Received" value={formatCurrency(biz.receivedTotal, cur)} tone="green" valueTone="green" />
        <StatCard label="Outstanding" value={formatCurrency(biz.receivables, cur)} tone="red" valueTone={biz.receivables > 0 ? "red" : "default"} />
      </div>

      <Card>
        <CardBody className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-steel-400" />
            <Input className="pl-9" placeholder="Search name, phone, email…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select className="sm:w-48" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All clients</option>
            <option value="due">Owing money</option>
            <option value="overdue">Overdue</option>
            <option value="clear">Fully paid</option>
          </Select>
          <Segmented value={view} onChange={setView} options={[{ value: "cards", label: "Cards" }, { value: "table", label: "Table" }]} className="self-start" />
        </CardBody>
      </Card>

      {view === "cards" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map((c) => {
            const products = productsByClient.get(c.id) ?? [];
            const initials = String(c.client.name ?? "?").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
            return (
              <Card key={c.id} className="flex flex-col transition-shadow hover:shadow-lg">
                <CardBody className="flex flex-1 flex-col gap-4">
                  <div className="flex items-start gap-3">
                    <Link href={`/clients/${c.id}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-instrument-600 font-display text-base font-bold text-white" aria-label={`Open ${c.client.name}`}>{initials}</Link>
                    <div className="min-w-0 flex-1">
                      <Link href={`/clients/${c.id}`} className="block truncate font-display text-base font-semibold text-instrument-600 hover:underline dark:text-gauge-300">{c.client.name}</Link>
                      <p className="truncate text-xs text-steel-500">{c.client.phone || c.client.email || "No contact details"}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {c.client.status === "inactive" && <Badge>Inactive</Badge>}
                        {c.overdue_count > 0 && <Badge tone="red">{c.overdue_count} overdue</Badge>}
                        {c.over_limit && <Badge tone="amber">Over limit</Badge>}
                        {c.credit > 0.004 && <Badge tone="green">Advance {formatCurrency(c.credit, cur)}</Badge>}
                        {c.due <= 0.004 && c.orders_count > 0 && <Badge tone="green">All paid</Badge>}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <button onClick={() => setModal({ open: true, client: c.client })} className="rounded-md p-2 text-steel-400 hover:bg-steel-100 hover:text-instrument-600 dark:hover:bg-steel-700" aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => (hasActivity(c) ? toast.error("This client has orders or payments, so it can't be deleted. Mark it Inactive instead.") : setDeleting(c.client))} className="rounded-md p-2 text-steel-400 hover:bg-danger/10 hover:text-danger" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-steel-50 p-3 text-center dark:bg-steel-900">
                    <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Billed</p><p className="truncate font-mono text-sm font-semibold">{formatCurrency(c.billed, cur)}</p></div>
                    <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Paid</p><p className="truncate font-mono text-sm font-semibold text-ok">{formatCurrency(c.received, cur)}</p></div>
                    <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-steel-400">Due</p><p className={`truncate font-mono text-sm font-semibold ${c.due > 0.004 ? "text-danger" : "text-steel-400"}`}>{formatCurrency(c.due, cur)}</p></div>
                  </div>

                  <div className="min-h-[2.75rem]">
                    <p className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-steel-400"><Package className="h-3 w-3" /> Products ordered</p>
                    {products.length === 0 ? (
                      <p className="text-xs text-steel-400">Nothing ordered yet.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {[...products].sort((a, b) => b.ordered - a.ordered).slice(0, 4).map((p) => (
                          <span key={p.key} className="inline-flex max-w-full items-center gap-1 rounded-full border border-steel-200 px-2 py-0.5 text-xs dark:border-steel-600">
                            <span className="truncate">{p.name}</span><span className="font-mono text-steel-400">×{p.ordered.toLocaleString("en-IN")}</span>
                          </span>
                        ))}
                        {products.length > 4 && <span className="rounded-full bg-steel-100 px-2 py-0.5 text-xs text-steel-500 dark:bg-steel-700 dark:text-steel-300">+{products.length - 4} more</span>}
                      </div>
                    )}
                  </div>

                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-steel-100 pt-3 text-xs text-steel-500 dark:border-steel-700">
                    <span>{c.orders_count} {c.orders_count === 1 ? "order" : "orders"}{c.last_order_date ? ` · last ${formatDate(c.last_order_date)}` : ""}</span>
                    <Link href={`/clients/${c.id}`} className="inline-flex items-center gap-1 font-semibold text-instrument-600 hover:underline dark:text-gauge-300">Records &amp; story <ArrowRight className="h-3.5 w-3.5" /></Link>
                  </div>
                </CardBody>
              </Card>
            );
          })}
          {!loading && rows.length === 0 && (
            <div className="col-span-full">
              <Card><CardBody>
                <EmptyState icon={UserRound} title={data.clients.length ? "No clients match." : "No clients yet"} action={!data.clients.length && <Button onClick={() => setModal({ open: true, client: null })}><Plus className="h-4 w-4" /> Add your first client</Button>}>
                  {!data.clients.length && "Add a client, then create orders and record their payments."}
                </EmptyState>
              </CardBody></Card>
            </div>
          )}
        </div>
      )}

      {view === "table" && (
      <Card>
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-steel-50 text-left text-xs uppercase tracking-wide text-steel-400 dark:bg-steel-900">
              <tr>
                <th className="px-4 py-3">Client</th><th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3 text-right">Orders</th><th className="px-4 py-3 text-right">Billed</th>
                <th className="px-4 py-3 text-right">Paid</th><th className="px-4 py-3 text-right">Due</th>
                <th className="px-4 py-3">Last payment</th><th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-t border-steel-100 dark:border-steel-700">
                  <td className="px-4 py-3">
                    <Link href={`/clients/${c.id}`} className="font-medium text-instrument-600 hover:underline dark:text-gauge-300">{c.client.name}</Link>
                    <div className="mt-0.5 flex gap-1">
                      {c.client.status === "inactive" && <Badge>Inactive</Badge>}
                      {c.overdue_count > 0 && <Badge tone="red">{c.overdue_count} overdue</Badge>}
                      {c.over_limit && <Badge tone="amber">Over limit</Badge>}
                      {c.credit > 0.004 && <Badge tone="green">Advance {formatCurrency(c.credit, cur)}</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-steel-500">{c.client.phone || "—"}</td>
                  <td className="px-4 py-3 text-right font-mono">{c.orders_count}</td>
                  <td className="px-4 py-3 text-right font-mono">{formatCurrency(c.billed, cur)}</td>
                  <td className="px-4 py-3 text-right font-mono text-ok">{formatCurrency(c.received, cur)}</td>
                  <td className={`px-4 py-3 text-right font-mono ${c.due > 0.004 ? "font-semibold text-danger" : "text-steel-400"}`}>{formatCurrency(c.due, cur)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-steel-500">{c.last_payment_date ? formatDate(c.last_payment_date) : "—"}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button onClick={() => setModal({ open: true, client: c.client })} className="rounded-md p-1.5 text-steel-400 hover:bg-steel-100 hover:text-instrument-600 dark:hover:bg-steel-700" aria-label="Edit"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => (hasActivity(c) ? toast.error("This client has orders or payments, so it can't be deleted. Mark it Inactive instead.") : setDeleting(c.client))} className="rounded-md p-1.5 text-steel-400 hover:bg-danger/10 hover:text-danger" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && rows.length === 0 && (
            <EmptyState icon={UserRound} title={data.clients.length ? "No clients match." : "No clients yet"} action={!data.clients.length && <Button onClick={() => setModal({ open: true, client: null })}><Plus className="h-4 w-4" /> Add your first client</Button>}>
              {!data.clients.length && "Add a client, then create orders and record their payments."}
            </EmptyState>
          )}
        </CardBody>
      </Card>
      )}

      <ClientFormModal open={modal.open} client={modal.client} onClose={() => setModal({ open: false, client: null })} />
      <ConfirmDialog target={deleting} title="Delete client?" busy={busy} onCancel={() => setDeleting(null)} onConfirm={confirmDelete}>
        "{deleting?.name}" has no orders or payments and will be removed permanently.
      </ConfirmDialog>
    </div>
  );
}
