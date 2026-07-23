import React, { useState } from "react";
import { emptyLocation } from "./destinationConstants";
import { validateLocation } from "./destinationValidation";

export default function ManageLocations({ destination, locationReferences, actions, ui, formatAddress }) {
  const { Button, Field, Pill, inputStyle, colors } = ui;
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState(null);
  const [errors, setErrors] = useState({});
  const open = (location = null) => { setEditing(location); setDraft(location ? { ...location } : emptyLocation()); setErrors({}); };
  const set = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const save = () => {
    const next = validateLocation(draft, destination.locations, editing?.id);
    setErrors(next);
    if (Object.keys(next).length) return;
    if (editing) actions.updateLocation(destination.id, editing.id, draft); else actions.addLocation(destination.id, draft);
    setDraft(null); setEditing(null);
  };
  return <div className="location-manager" style={{ borderTop: `1px solid ${colors.LINE}`, paddingTop: 12 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}><strong style={{ fontSize: 13 }}>Locations</strong><Button onClick={() => open()}>+ Add location</Button></div>
    {destination.locations.map((l) => {
      const refs = locationReferences(l.id);
      return <div className="location-card" key={l.id} style={{ border: `1px solid ${colors.LINE}`, borderRadius: 6, padding: 10, marginBottom: 8 }}>
        <div className="location-card-layout" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><div><div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}><b style={{ fontSize: 12.5 }}>{l.label}</b>{l.isDefault && <Pill text="Default" tone="blue" />}<Pill text={l.status} tone={l.status === "Active" ? "good" : "default"} /></div><div style={{ fontSize: 11.5, color: colors.SLATE, marginTop: 3 }}>{formatAddress(l) || "No address entered"}</div></div>
          <div className="location-card-actions" style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "flex-end" }}><Button onClick={() => open(l)}>Edit</Button>{l.status === "Active" && !l.isDefault && <Button onClick={() => actions.setDefaultLocation(destination.id, l.id)}>Make default</Button>}<Button onClick={() => actions.toggleLocationStatus(destination.id, l.id)}>{l.status === "Active" ? "Deactivate" : "Activate"}</Button><Button disabled={refs.referenced || destination.locations.length === 1} onClick={() => actions.deleteLocation(destination.id, l.id)}>Delete</Button></div>
        </div>
        {refs.referenced && <div style={{ fontSize: 10.5, color: colors.AMBER, marginTop: 5 }}>Referenced by existing carton or dispatch history; deletion is blocked.</div>}
      </div>;
    })}
    {draft && <div style={{ background: "#FAFBFC", border: `1px solid ${colors.LINE}`, borderRadius: 6, padding: 12, marginTop: 10 }}>
      <strong style={{ fontSize: 13 }}>{editing ? "Edit location" : "New location"}</strong>
      <Field label="Label"><input value={draft.label} onChange={(e) => set("label", e.target.value)} style={inputStyle} />{errors.label && <Err text={errors.label} color={colors.RED} />}</Field>
      <Field label="Address line 1"><input value={draft.addressLine1} onChange={(e) => set("addressLine1", e.target.value)} style={inputStyle} /></Field>
      <Field label="Address line 2"><input value={draft.addressLine2} onChange={(e) => set("addressLine2", e.target.value)} style={inputStyle} /></Field>
      <div className="responsive-form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}><Field label="Landmark"><input value={draft.landmark} onChange={(e) => set("landmark", e.target.value)} style={inputStyle} /></Field><Field label="City"><input value={draft.city} onChange={(e) => set("city", e.target.value)} style={inputStyle} /></Field><Field label="State"><input value={draft.state} onChange={(e) => set("state", e.target.value)} style={inputStyle} /></Field><Field label="Pincode"><input value={draft.pincode} maxLength={6} onChange={(e) => set("pincode", e.target.value)} style={inputStyle} />{errors.pincode && <Err text={errors.pincode} color={colors.RED} />}</Field></div>
      <Field label="Country"><input value={draft.country} onChange={(e) => set("country", e.target.value)} style={inputStyle} /></Field>
      <div className="responsive-form-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}><Field label="Contact person"><input value={draft.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} style={inputStyle} /></Field><Field label="Contact phone"><input value={draft.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} style={inputStyle} /></Field></div>
      <Field label="Contact email"><input type="email" value={draft.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} style={inputStyle} /></Field>
      <Field label="Delivery instructions"><textarea value={draft.deliveryInstructions} onChange={(e) => set("deliveryInstructions", e.target.value)} style={{ ...inputStyle, minHeight: 55 }} /></Field>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><Button onClick={() => setDraft(null)}>Cancel</Button><Button kind="primary" onClick={save}>Save location</Button></div>
    </div>}
  </div>;
}

function Err({ text, color }) { return <div style={{ color, fontSize: 11, marginTop: 4 }}>{text}</div>; }
