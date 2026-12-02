"use client";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { facilitySchema } from "@/lib/schemas";
import { FACILITY_TYPES } from "@/lib/facilities";
import { createDoc, errorMessage, logActivity, newId, notifySaved, updateDocById } from "@/lib/firestore-service";
import { Modal } from "@/components/ui/Modal";
import { Input, Label, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";

const blank = (type) => ({
  name: "", type, provider: "", phone: "", monthly_amount: "", due_day: type === "electricity" ? "" : 5, deposit: "", start_date: "",
  meter_no: "", demand_charge: type === "electricity" ? 250 : "", meter_charge: type === "electricity" ? 250 : "", status: "active", notes: "",
});
const numOrNull = (v) => (v === "" || v == null ? null : Number(v));

/** Add or edit a place: factory, godown, staff room, an electricity meter, or anything else paid monthly. */
export function FacilityFormModal({ open, onClose, facility, defaultType = "factory_rent" }) {
  const { user } = useAuth();
  const { today } = useData();
  const idRef = useRef("");
  const { register, handleSubmit, reset, watch, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(facilitySchema), defaultValues: blank(defaultType) });

  useEffect(() => {
    if (!open) return;
    idRef.current = facility?.id ?? newId("facilities");
    reset(facility ? { ...blank(facility.type), ...Object.fromEntries(Object.entries(facility).map(([k, v]) => [k, v ?? ""])) } : { ...blank(defaultType), start_date: today ?? "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, facility, defaultType]);

  const type = watch("type");
  const meter = type === "electricity";

  async function onSubmit(v) {
    try {
      const fields = {
        name: v.name.trim(), type: v.type, provider: v.provider ?? "", phone: v.phone ?? "",
        monthly_amount: meter ? null : numOrNull(v.monthly_amount), due_day: meter ? null : numOrNull(v.due_day),
        deposit: numOrNull(v.deposit), start_date: v.start_date ?? "", meter_no: v.meter_no ?? "",
        demand_charge: meter ? numOrNull(v.demand_charge) : null, meter_charge: meter ? numOrNull(v.meter_charge) : null,
        status: v.status, notes: v.notes ?? "", updated_at: Date.now(),
      };
      if (facility) {
        notifySaved(await updateDocById("facilities", facility.id, fields), "Updated");
        logActivity("edited", "facility", fields.name);
      } else notifySaved(await createDoc("facilities", { ...fields, created_at: Date.now(), created_by: user?.email ?? "" }, idRef.current), "Added");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, "Could not save"));
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={facility ? "Edit place" : "Add place"} size="lg">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label>Type *</Label>
            <Select {...register("type")}>{FACILITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select>
          </div>
          <div>
            <Label>Name *</Label>
            <Input {...register("name")} error={errors.name?.message} placeholder={meter ? "e.g. Factory main meter" : "e.g. Main factory shed"} />
          </div>
          <div>
            <Label>{meter ? "Electricity office / seller" : "Landlord / owner"}</Label>
            <Input {...register("provider")} />
          </div>
          <div>
            <Label>Phone</Label>
            <Input type="tel" inputMode="tel" {...register("phone")} />
          </div>
          {meter ? (
            <>
              <div><Label>Meter number</Label><Input {...register("meter_no")} /></div>
              <div><Label>Start date</Label><Input type="date" {...register("start_date")} error={errors.start_date?.message} /></div>
              <div><Label>Default demand charge</Label><Input type="number" step="0.01" min="0" inputMode="decimal" {...register("demand_charge")} error={errors.demand_charge?.message} /></div>
              <div><Label>Default meter charge</Label><Input type="number" step="0.01" min="0" inputMode="decimal" {...register("meter_charge")} error={errors.meter_charge?.message} /></div>
            </>
          ) : (
            <>
              <div><Label>Monthly rent / amount</Label><Input type="number" step="0.01" min="0" inputMode="decimal" className="text-right font-mono font-semibold" {...register("monthly_amount")} error={errors.monthly_amount?.message} /></div>
              <div><Label>Due on day of month (1–28)</Label><Input type="number" min="1" max="28" inputMode="numeric" {...register("due_day")} error={errors.due_day?.message} /></div>
              <div><Label>Advance / deposit paid</Label><Input type="number" step="0.01" min="0" inputMode="decimal" {...register("deposit")} error={errors.deposit?.message} /></div>
              <div><Label>Rent starts</Label><Input type="date" {...register("start_date")} error={errors.start_date?.message} /></div>
            </>
          )}
          <div>
            <Label>Status</Label>
            <Select {...register("status")}><option value="active">Active</option><option value="inactive">Inactive (stopped / moved out)</option></Select>
          </div>
        </div>
        <div><Label>Notes</Label><Textarea rows={2} {...register("notes")} placeholder="Agreement details, increase date, contact…" /></div>
        {!meter && <p className="rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-500 dark:bg-steel-900 dark:text-steel-400">Each month, "Generate bills" on the Facilities page creates this rent bill automatically. The first bill month is the month of "Rent starts".</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={isSubmitting}>{facility ? "Save Changes" : "Add Place"}</Button>
        </div>
      </form>
    </Modal>
  );
}
