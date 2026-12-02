"use client";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { useSettings } from "@/contexts/SettingsContext";
import { facilityPaymentSchema } from "@/lib/schemas";
import { PAYMENT_METHODS } from "@/lib/constants";
import { createDoc, errorMessage, logActivity, newId, notifySaved, updateDocById } from "@/lib/firestore-service";
import { formatCurrency, formatDate, round2 } from "@/lib/utils";
import { Modal } from "@/components/ui/Modal";
import { Input, Label, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";

/** Pay rent / a bill. Pick a bill to pay it directly, or leave it on "oldest unpaid first". */
export function FacilityPaymentModal({ open, onClose, payment, facilityId = "", billId = "" }) {
  const { user } = useAuth();
  const { settings } = useSettings();
  const { data, biz, today } = useData();
  const idRef = useRef("");
  const cur = settings.currency;
  const { register, handleSubmit, reset, watch, setValue, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(facilityPaymentSchema),
    defaultValues: { facility_id: "", bill_id: "", amount: "", date: "", method: "cash", reference: "", notes: "" },
  });

  useEffect(() => {
    if (!open) return;
    idRef.current = payment?.id ?? newId("facility_payments");
    const stat = biz.facilityStats.find((s) => s.id === (payment?.facility_id ?? facilityId));
    const row = stat?.rows.find((r) => r.bill.id === billId);
    reset(
      payment
        ? { facility_id: payment.facility_id, bill_id: payment.bill_id ?? "", amount: payment.amount, date: payment.date, method: payment.method ?? "cash", reference: payment.reference ?? "", notes: payment.notes ?? "" }
        : { facility_id: facilityId, bill_id: billId, amount: row ? row.due : stat && stat.due > 0 ? stat.due : "", date: today ?? "", method: "cash", reference: "", notes: "" }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, payment, facilityId, billId]);

  const fid = watch("facility_id");
  const bid = watch("bill_id");
  const stat = biz.facilityStats.find((s) => s.id === fid);
  const openRows = (stat?.rows ?? []).filter((r) => r.due > 0.004 || r.bill.id === (payment?.bill_id ?? ""));
  const places = data.facilities.filter((f) => f.status !== "inactive" || f.id === fid);

  function pickBill(id) {
    const r = stat?.rows.find((x) => x.bill.id === id);
    if (r && r.due > 0) setValue("amount", r.due, { shouldValidate: true });
  }

  async function onSubmit(v) {
    if (today && v.date > today) {
      setError("date", { message: "Date can't be in the future" });
      return;
    }
    try {
      const fields = { facility_id: v.facility_id, bill_id: v.bill_id || "", amount: round2(v.amount), date: v.date, method: v.method, reference: v.reference ?? "", notes: v.notes ?? "", updated_at: Date.now() };
      if (payment) {
        notifySaved(await updateDocById("facility_payments", payment.id, fields), "Updated");
        logActivity("edited", "facility payment", `${formatCurrency(payment.amount, cur)} → ${formatCurrency(fields.amount, cur)}, ${fields.date}`);
      } else notifySaved(await createDoc("facility_payments", { ...fields, created_at: Date.now(), created_by: user?.email ?? "" }, idRef.current), "Payment recorded");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, "Could not save"));
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={payment ? "Edit payment" : "Pay rent / bill"} size="md">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <Label>Place / meter *</Label>
          <Select {...register("facility_id", { onChange: () => setValue("bill_id", "") })} error={errors.facility_id?.message} disabled={!!payment}>
            <option value="">Select</option>
            {places.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </div>
        {stat && (
          <p className="rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-500 dark:bg-steel-900 dark:text-steel-400">
            Billed {formatCurrency(stat.billed, cur)} · paid {formatCurrency(stat.paid, cur)} · <strong className={stat.due > 0 ? "text-danger" : ""}>due {formatCurrency(stat.due, cur)}</strong>
            {stat.credit > 0 ? ` · advance ${formatCurrency(stat.credit, cur)}` : ""}
          </p>
        )}
        <div>
          <Label>Pay which bill?</Label>
          <Select {...register("bill_id", { onChange: (e) => pickBill(e.target.value) })}>
            <option value="">Oldest unpaid first</option>
            {openRows.map((r) => <option key={r.bill.id} value={r.bill.id}>{r.bill.month || formatDate(r.bill.date)} · {formatCurrency(r.total, cur)}{r.due > 0 ? ` (due ${formatCurrency(r.due, cur)})` : " (paid)"}</option>)}
          </Select>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label>Amount *</Label>
            <Input type="number" step="0.01" min="0" inputMode="decimal" className="h-12 text-right font-mono text-base font-semibold" {...register("amount")} error={errors.amount?.message} />
          </div>
          <div>
            <Label>Date *</Label>
            <Input type="date" {...register("date")} error={errors.date?.message} max={today ?? undefined} />
          </div>
          <div>
            <Label>Paid by</Label>
            <Select {...register("method")}>{PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>
          </div>
          <div>
            <Label>Reference</Label>
            <Input {...register("reference")} placeholder="Receipt / txn no." />
          </div>
        </div>
        <div><Label>Notes</Label><Textarea rows={2} {...register("notes")} /></div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={isSubmitting}>{payment ? "Save Changes" : "Record Payment"}</Button>
        </div>
      </form>
    </Modal>
  );
}
