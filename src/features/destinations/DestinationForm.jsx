import React, { useState } from "react";
import { DESTINATION_CATEGORIES, emptyDestination } from "./destinationConstants";
import { validateDestination, validateLocation } from "./destinationValidation";

export default function DestinationForm({ destination, destinations, onSave, onCancel, ui }) {
  const { Button, Field, inputStyle, colors } = ui;
  const [draft, setDraft] = useState(() => destination ? { ...destination, locations: destination.locations.map((l) => ({ ...l })) } : emptyDestination());
  const [errors, setErrors] = useState({});
  const first = draft.locations[0];
  const set = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const setFirst = (key, value) => setDraft((d) => ({ ...d, locations: [{ ...d.locations[0], [key]: value }, ...d.locations.slice(1)] }));

  function submit() {
    const nextErrors = validateDestination(draft, destinations, destination?.id);
    if (!destination) Object.assign(nextErrors, Object.fromEntries(Object.entries(validateLocation(first, [])).map(([k, v]) => [`location.${k}`, v])));
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    onSave({ ...draft, destinationCode: draft.destinationCode.trim().toUpperCase(), name: draft.name.trim() });
  }

  return <div className="destination-form">
    <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 14 }}>{destination ? "Edit destination" : "New destination"}</div>
    <Field label="Category">
      <select value={draft.category} onChange={(e) => set("category", e.target.value)} style={inputStyle}>{DESTINATION_CATEGORIES.map((c) => <option key={c.key}>{c.key}</option>)}</select>
      <div style={{ fontSize: 11, color: colors.SLATE, marginTop: 5 }}>{DESTINATION_CATEGORIES.find((c) => c.key === draft.category)?.hint}</div>
      {errors.category && <Error text={errors.category} color={colors.RED} />}
    </Field>
    <Field label="Destination Name"><input value={draft.name} onChange={(e) => set("name", e.target.value)} style={inputStyle} />{errors.name && <Error text={errors.name} color={colors.RED} />}</Field>
    <div className="responsive-form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
      <Field label="Destination code"><input value={draft.destinationCode} onChange={(e) => set("destinationCode", e.target.value.toUpperCase())} placeholder="e.g. DST-GOOGLE" style={inputStyle} />{errors.destinationCode && <Error text={errors.destinationCode} color={colors.RED} />}</Field>
      <Field label="Status"><select value={draft.status} onChange={(e) => set("status", e.target.value)} style={inputStyle}><option>Active</option><option>Inactive</option></select></Field>
    </div>
    <div className="responsive-form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
      <Field label="Contact person"><input value={draft.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} style={inputStyle} /></Field>
      <Field label="Contact phone"><input value={draft.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} style={inputStyle} /></Field>
    </div>
    <Field label="Contact email"><input type="email" value={draft.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} style={inputStyle} /></Field>
    <Field label="Notes"><textarea value={draft.notes} onChange={(e) => set("notes", e.target.value)} style={{ ...inputStyle, minHeight: 64 }} /></Field>
    {!destination && <div style={{ borderTop: `1px solid ${colors.LINE}`, paddingTop: 12 }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10 }}>First location</div>
      <Field label="Location label"><input value={first.label} onChange={(e) => setFirst("label", e.target.value)} placeholder="e.g. Bangalore Office" style={inputStyle} />{errors["location.label"] && <Error text={errors["location.label"]} color={colors.RED} />}</Field>
      <Field label="Address line 1"><input value={first.addressLine1} onChange={(e) => setFirst("addressLine1", e.target.value)} style={inputStyle} /></Field>
      <div className="responsive-form-grid responsive-form-grid--three" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px", gap: 8 }}>
        <Field label="City"><input value={first.city} onChange={(e) => setFirst("city", e.target.value)} style={inputStyle} /></Field>
        <Field label="State"><input value={first.state} onChange={(e) => setFirst("state", e.target.value)} style={inputStyle} /></Field>
        <Field label="Pincode"><input value={first.pincode} onChange={(e) => setFirst("pincode", e.target.value)} maxLength={6} style={inputStyle} />{errors["location.pincode"] && <Error text={errors["location.pincode"]} color={colors.RED} />}</Field>
      </div>
    </div>}
    <div className="form-footer-actions" style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}><Button onClick={onCancel}>Cancel</Button><Button kind="primary" onClick={submit}>Save destination</Button></div>
  </div>;
}

function Error({ text, color }) { return <div style={{ color, fontSize: 11, marginTop: 4 }}>{text}</div>; }
