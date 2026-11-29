import { ActionForm } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { Option } from "@/lib/server/maintenance";
import { ASSET_KINDS, ASSET_STATUS, KIND_LABEL } from "@/lib/maintenance-ui";
import { saveAsset } from "../actions";

export interface AssetValues {
  id?: string; property_id?: string; unit?: string; name?: string; kind?: string; location?: string; make?: string | null; model?: string | null;
  serial_number?: string | null; installed_on?: string | null; warranty_until?: string | null; vendor_id?: string | null; status?: string; notes?: string;
}

/** Add or edit a piece of equipment. */
export function AssetForm({ values = {}, properties, rooms, vendors, testId }: { values?: AssetValues; properties: Option[]; rooms: Option[]; vendors: Option[]; testId?: string }) {
  return (
    <ActionForm action={saveAsset} submitLabel={values.id ? "Save" : "Add equipment"} testId={testId}>
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input name="name" required maxLength={160} defaultValue={values.name ?? ""} placeholder="e.g. Room 204 PTAC unit" /></Field>
        <Field label="Type"><Select name="kind" defaultValue={values.kind ?? "other"} className="w-full">{ASSET_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</Select></Field>
        <Field label="Property"><Select name="property_id" defaultValue={values.property_id ?? ""} className="w-full" required><option value="">Pick a property</option>{properties.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
        <Field label="Room (optional)"><Select name="unit" defaultValue={values.unit ?? ""} className="w-full"><option value="">Not in a room</option>{rooms.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></Field>
        <Field label="Where exactly"><Input name="location" maxLength={120} defaultValue={values.location ?? ""} placeholder="e.g. Basement, under the window" /></Field>
        <Field label="Status"><Select name="status" defaultValue={values.status ?? "in_service"} className="w-full">{Object.entries(ASSET_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Make"><Input name="make" maxLength={80} defaultValue={values.make ?? ""} /></Field>
        <Field label="Model"><Input name="model" maxLength={80} defaultValue={values.model ?? ""} /></Field>
        <Field label="Serial number"><Input name="serial_number" maxLength={80} defaultValue={values.serial_number ?? ""} /></Field>
        <Field label="Service vendor"><Select name="vendor_id" defaultValue={values.vendor_id ?? ""} className="w-full"><option value="">None</option>{vendors.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</Select></Field>
        <Field label="Installed"><Input name="installed_on" type="date" defaultValue={values.installed_on ?? ""} /></Field>
        <Field label="Warranty until"><Input name="warranty_until" type="date" defaultValue={values.warranty_until ?? ""} /></Field>
      </div>
      <Field label="Notes"><Textarea name="notes" rows={2} maxLength={4000} defaultValue={values.notes ?? ""} /></Field>
    </ActionForm>
  );
}
