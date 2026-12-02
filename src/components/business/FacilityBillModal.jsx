"use client";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { useSettings } from "@/contexts/SettingsContext";
import { facilityBillSchema } from "@/lib/schemas";
import { PAYMENT_METHODS } from "@/lib/constants";
import { dueDateFor, isMeter, monthOf, rechargeBreakdown } from "@/lib/facilities";
import { createDoc, deleteDocById, errorMessage, logActivity, newId, notifySaved, updateDocById } from "@/lib/firestore-service";
import { formatCurrency, round2 } from "@/lib/utils";
import { Modal } from "@/components/ui/Modal";
import { Input, Label, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";

const numOrNull = (v) => (v === "" || v == null ? null : Number(v));

/**
 * Rent / other places: a bill that becomes due. Electricity meter: a recharge, which is
 * normally paid straight away (the bill and its payment are saved together).
 */
export function FacilityBillModal({ open, onClose, bill, facilityId = "" }) {
  const { user } = useAuth();
  const { data, today } = useData();
  const { settings } = useSettings();
  const idRef = useRef("");
  const { register, handleSubmit, reset, watch, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(facilityBillSchema),
    defaultValues: { facility_id: "", date: "", amount: "", demand_charge: "", meter_charge: "", units: "", source: "local", paid_by: "", paid_now: false, method: "cash", note: "" },
  });

  useEffect(() => {
    if (!open) return;
    idRef.current = bill?.id ?? newId("facility_bills");
    const f = data.facilities.find((x) => x.id === (bill?.facility_id ?? facilityId));
    if (bill) {
      const pay = data.facility_payments.find((p) => p.id === `${bill.id}_pay`);
      reset({ facility_id: bill.facility_id, date: bill.date, amount: bill.amount, demand_charge: bill.demand_charge ?? "", meter_charge: bill.meter_charge ?? "", units: bill.units ?? "", source: bill.source ?? "local", paid_by: bill.paid_by ?? "", paid_now: !!pay, method: pay?.method ?? "cash", note: bill.note ?? "" });
    } else {
      reset({ facility_id: facilityId, date: today ?? "", amount: f && !isMeter(f) ? f.monthly_amount ?? "" : "", demand_charge: f?.demand_charge ?? "", meter_charge: f?.meter_charge ?? "", units: "", source: "local", paid_by: "", paid_now: !!f && isMeter(f), method: "cash", note: "" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, bill, facilityId]);

  const fid = watch("facility_id");
  const facility = data.facilities.find((f) => f.id === fid);
  const meter = isMeter(facility);
  const paidNow = watch("paid_now");
  const br = rechargeBreakdown({ amount: watch("amount"), demand_charge: watch("demand_charge"), meter_charge: watch("meter_charge") });
  const cur = settings.currency;

  async function onSubmit(v) {
    try {
      const month = monthOf(v.date);
      const fields = {
        facility_id: v.facility_id, kind: meter ? "recharge" : "rent", month, date: v.date,
        due_date: meter ? v.date : dueDateFor(facility, month), amount: round2(v.amount),
        demand_charge: meter ? numOrNull(v.demand_charge) : null, meter_charge: meter ? numOrNull(v.meter_charge) : null,
        units: meter ? numOrNull(v.units) : null, source: meter ? v.source ?? "local" : "", paid_by: v.paid_by ?? "", note: v.note ?? "", updated_at: Date.now(),
      };
      const id = idRef.current;
      if (bill) {
        notifySaved(await updateDocById("facility_bills", id, fields), "Updated");
        logActivity("edited", "facility bill", `${facility?.name ?? ""} ${formatCurrency(bill.amount, cur)} → ${formatCurrency(fields.amount, cur)}`);
      } else {
        await createDoc("facility_bills", { ...fields, created_at: Date.now(), created_by: user?.email ?? "" }, id);
      }
      // Prepaid recharge: keep the matching payment in step with the bill.
      const payId = `${id}_pay`;
      const existing = data.facility_payments.find((p) => p.id === payId);
      if (meter && v.paid_now) {
        const pay = { facility_id: v.facility_id, bill_id: id, amount: fields.amount, date: v.date, method: v.method ?? "cash", reference: "Recharge", notes: v.paid_by ? `Paid by ${v.paid_by}` : "", updated_at: Date.now() };
        if (existing) await updateDocById("facility_payments", payId, pay);
        else await createDoc("facility_payments", { ...pay, created_at: Date.now(), created_by: user?.email ?? "" }, payId);
      } else if (existing) {
        await deleteDocById("facility_payments", payId);
      }
      if (!bill) notifySaved({ queued: false }, meter ? "Recharge saved" : "Bill saved");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, "Could not save"));
    }
  }

  const places = data.facilities.filter((f) => f.status !== "inactive" || f.id === fid);

  return (
    <Modal open={open} onClose={onClose} title={bill ? (meter ? "Edit recharge" : "Edit bill") : meter ? "Add electricity recharge" : "Add bill"} size="lg">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label>Place / meter *</Label>
            <Select {...register("facility_id")} error={errors.facility_id?.message} disabled={!!bill}>
              <option value="">Select</option>
              {places.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>{meter ? "Recharge date *" : "Bill date *"}</Label>
            <Input type="date" {...register("date")} error={errors.date?.message} />
          </div>
          <div>
            <Label>{meter ? "Recharge amount *" : "Amount *"}</Label>
            <Input type="number" step="0.01" min="0" inputMode="decimal" className="h-12 text-right font-mono text-base font-semibold" {...register("amount")} error={errors.amount?.message} />
          </div>
          {meter && (
            <div>
              <Label>Units bought (kWh, optional)</Label>
              <Input type="number" step="0.01" min="0" inputMode="decimal" className="h-12 text-right font-mono text-base" {...register("units")} />
            </div>
          )}
        </div>

        {meter && (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div><Label>Demand charge</Label><Input type="number" step="0.01" min="0" inputMode="decimal" className="text-right font-mono" {...register("demand_charge")} /></div>
              <div><Label>Meter charge</Label><Input type="number" step="0.01" min="0" inputMode="decimal" className="text-right font-mono" {...register("meter_charge")} /></div>
              <div><Label>Source</Label><Select {...register("source")}><option value="local">Local</option><option value="official">Official</option></Select></div>
              <div><Label>Paid by</Label><Input {...register("paid_by")} placeholder="Who paid" /></div>
            </div>
            <p className="rounded-lg bg-steel-50 px-3 py-2 text-sm dark:bg-steel-900">
              Energy bought: <strong className="font-mono">{formatCurrency(br.energy, cur)}</strong>
              <span className="text-xs text-steel-400"> = {formatCurrency(br.amount, cur)} − demand {formatCurrency(br.demand, cur)} − meter {formatCurrency(br.meter, cur)}</span>
            </p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" {...register("paid_now")} /> Paid now (prepaid recharge). Records the payment too.</label>
            {paidNow && <div className="max-w-xs"><Label>Paid by (method)</Label><Select {...register("method")}>{PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select></div>}
          </>
        )}
        {!meter && facility && <p className="rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-500 dark:bg-steel-900 dark:text-steel-400">Due on {dueDateFor(facility, monthOf(watch("date")) || "0000-00")}. Record the payment separately with "Pay".</p>}
        <div><Label>Note</Label><Textarea rows={2} {...register("note")} placeholder="e.g. rent increase, arrears" /></div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={isSubmitting}>{bill ? "Save Changes" : meter ? "Save Recharge" : "Save Bill"}</Button>
        </div>
      </form>
    </Modal>
  );
}
