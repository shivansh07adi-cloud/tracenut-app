import React, { useMemo, useState } from "react";
import { APPLICABILITY_TYPES, MATERIAL_CATEGORIES } from "./inventoryConstants.js";
import { normalizeMaterial } from "./inventoryUtils.js";
import { validateMaterial } from "./materialValidation.js";

const blank = () => ({ materialCode: "", name: "", category: "Ingredient", status: "Active", unitOfMeasure: "pcs", applicabilityType: "All Product Lines", applicableProductLineIds: [], applicableSkuIds: [], lotTrackingRequired: false, expiryTrackingRequired: false, reorderPoint: 0, minimumStock: 0, maximumStock: 0, defaultSupplier: "", storageConditions: "" });

export default function MaterialForm({ material, materials, productLines, products, onSave, onClose, ui }) {
  const { Modal, Button, Field, inputStyle, colors } = ui;
  const initial = useMemo(() => material ? normalizeMaterial(material) : blank(), [material]);
  const [form, setForm] = useState(initial); const [errors, setErrors] = useState({}); const [confirmDiscard, setConfirmDiscard] = useState(false); const [skuSearch, setSkuSearch] = useState("");
  const [touched, setTouched] = useState({}); const [submitted, setSubmitted] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (key, value) => { setForm((f) => ({ ...f, [key]: value })); setErrors((e) => ({ ...e, [key]: undefined })); };
  const toggle = (key, id) => set(key, form[key].includes(id) ? form[key].filter((x) => x !== id) : [...form[key], id]);
  const requestClose = () => dirty ? setConfirmDiscard(true) : onClose();
  const validation = validateMaterial(form, materials, material?.id);
  const save = () => { setSubmitted(true); const next = validateMaterial(form, materials, material?.id); setErrors(next); if (Object.keys(next).length) return; onSave({ ...form, materialCode: form.materialCode.trim().toUpperCase(), name: form.name.trim() }); };
  const activeLines = productLines.filter((l) => l.status !== "Inactive");
  const filteredProducts = products.filter((p) => [p.productLineNameSnapshot, p.productName, p.flavour, p.packSize, p.skuCode, p.retailBarcode].join(" ").toLowerCase().includes(skuSearch.toLowerCase()));
  return <Modal title={material ? "Edit Material" : "Add Material"} onClose={requestClose} width={760}>
    <Section title="Basic Information"><div style={grid}><Input field="name" label="Material Name" /><Input field="materialCode" label="Material Code" upper /><Select field="category" label="Category" options={MATERIAL_CATEGORIES} /><Select field="status" label="Status" options={["Active","Inactive"]} /></div></Section>
    <Section title="Applicability"><Field label="Where is this material used?"><select value={form.applicabilityType} onChange={(e) => { const value=e.target.value; setForm((f) => ({ ...f, applicabilityType:value, applicableProductLineIds:value === "Selected Product Lines" ? f.applicableProductLineIds : [], applicableSkuIds:value === "Selected SKUs" ? f.applicableSkuIds : [] })); }} style={inputStyle}>{APPLICABILITY_TYPES.map((x) => <option key={x}>{x}</option>)}</select><Err field="applicabilityType" /></Field>
      {form.applicabilityType === "Selected Product Lines" && <ChoiceList>{activeLines.map((l) => <Check key={l.id} checked={form.applicableProductLineIds.includes(l.id)} onChange={() => toggle("applicableProductLineIds", l.id)} label={`${l.name} (${l.code})`} />)}<Err field="applicableProductLineIds" /></ChoiceList>}
      {form.applicabilityType === "Selected SKUs" && <><input value={skuSearch} onChange={(e) => setSkuSearch(e.target.value)} placeholder="Search product, flavour, size, SKU, or barcode" style={{ ...inputStyle, marginBottom: 8 }} /><ChoiceList>{activeLines.map((line) => { const skus=filteredProducts.filter((p) => (p.productLineId || p.line_id) === line.id); return skus.length ? <div key={line.id}><b style={{ fontSize: 11 }}>{line.name}</b>{skus.map((p) => <Check key={p.id} checked={form.applicableSkuIds.includes(p.id)} onChange={() => toggle("applicableSkuIds", p.id)} label={`${p.flavour} ${p.packSize || p.size}${p.skuCode ? ` · ${p.skuCode}` : ""}`} />)}</div> : null; })}<Err field="applicableSkuIds" /></ChoiceList></>}
    </Section>
    <Section title="Stock Configuration"><div style={grid}><Select field="unitOfMeasure" label="Unit of Measure" options={["pcs","kg","g","litre","ml"]} /><NumberInput field="reorderPoint" label="Reorder Point" /><NumberInput field="minimumStock" label="Minimum Stock" /><NumberInput field="maximumStock" label="Maximum Stock" /></div></Section>
    <Section title="Tracking"><div style={grid}><YesNo field="lotTrackingRequired" label="Lot Tracking Required" help="Track supplier and internal lots used in production." /><YesNo field="expiryTrackingRequired" label="Expiry Tracking Required" help="Track manufacturing and expiry dates for received lots." /></div></Section>
    <Section title="Supplier and Storage"><Field label="Default Supplier"><input value={form.defaultSupplier} onChange={(e) => set("defaultSupplier", e.target.value)} style={inputStyle} /></Field><Field label="Storage Conditions"><textarea value={form.storageConditions} onChange={(e) => set("storageConditions", e.target.value)} placeholder="Store in a cool, dry place away from direct sunlight." style={{ ...inputStyle, minHeight: 70 }} /></Field></Section>
    {confirmDiscard && <div style={{ background: "#FDF8F0", border: `1px solid ${colors.AMBER}`, padding: 10, borderRadius: 6, marginBottom: 10 }}>Discard unsaved changes? <Button onClick={() => setConfirmDiscard(false)}>Keep editing</Button> <Button kind="danger" onClick={onClose}>Discard</Button></div>}
    <div style={{ display:"flex",justifyContent:"flex-end",gap:8 }}><Button onClick={requestClose}>Cancel</Button><Button kind="primary" disabled={Object.keys(validation).length > 0} onClick={save}>{material ? "Save Changes" : "Create Material"}</Button></div>
  </Modal>;

  function Input({ field, label, upper }) { return <Field label={label}><input value={form[field]} onChange={(e) => set(field, upper ? e.target.value.toUpperCase() : e.target.value)} onBlur={()=>setTouched(t=>({...t,[field]:true}))} aria-invalid={Boolean((submitted||touched[field])&&validation[field])} style={inputStyle} /><Err field={field} /></Field>; }
  function NumberInput({ field, label }) { return <Field label={label}><input type="number" min="0" value={form[field]} onChange={(e) => set(field, Number(e.target.value))} onBlur={()=>setTouched(t=>({...t,[field]:true}))} style={inputStyle} /><Err field={field} /></Field>; }
  function Select({ field, label, options }) { return <Field label={label}><select value={form[field]} onChange={(e) => set(field,e.target.value)} onBlur={()=>setTouched(t=>({...t,[field]:true}))} style={inputStyle}>{options.map((x)=><option key={x}>{x}</option>)}</select><Err field={field} /></Field>; }
  function YesNo({ field,label,help }) { return <Field label={label}><select value={form[field] ? "Yes":"No"} onChange={(e)=>set(field,e.target.value==="Yes")} style={inputStyle}><option>Yes</option><option>No</option></select><div style={{fontSize:10.5,color:colors.SLATE,marginTop:4}}>{help}</div></Field>; }
  function Err({ field }) { const message = errors[field] || validation[field]; return (submitted||touched[field])&&message ? <div role="alert" style={{fontSize:11,color:colors.RED,marginTop:4}}>{message}</div> : null; }
}
const grid={display:"grid",gridTemplateColumns:"1fr 1fr",gap:12};
function Section({title,children}){return <div style={{marginBottom:18}}><div style={{fontSize:11,fontWeight:800,textTransform:"uppercase",letterSpacing:.5,marginBottom:9}}>{title}</div>{children}</div>}
function ChoiceList({children}){return <div style={{maxHeight:190,overflowY:"auto",border:"1px solid #E2E6ED",borderRadius:6,padding:9,marginTop:7}}>{children}</div>}
function Check({checked,onChange,label}){return <label style={{display:"flex",gap:7,alignItems:"center",fontSize:12,padding:"4px 0"}}><input type="checkbox" checked={checked} onChange={onChange}/>{label}</label>}
