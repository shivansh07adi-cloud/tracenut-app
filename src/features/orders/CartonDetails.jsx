import React from "react";
import { normalizeCartonTraceability } from "./cartonTraceability";

const value = (v) => v || "—";
const when = (v) => v ? new Date(v).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";

export default function CartonDetails({ carton: raw, store, onClose, ui }) {
  const { Modal, Pill, colors } = ui;
  const carton = normalizeCartonTraceability(raw);
  const warehouse = store.warehouses.find((w) => w.id === carton.warehouse_id);
  const destination = store.destinations.find((d) => d.id === carton.reserved_destination_id);
  const location = destination?.locations.find((l) => l.id === carton.reserved_location_id);
  const fields = [
    ["Carton code", carton.code], ["Status", carton.status], ["Warehouse", carton.warehouseNameSnapshot || warehouse?.name],
    ["Created by", carton.createdBy], ["Created", when(carton.createdAt)], ["Packed by", carton.packedBy], ["Packed", when(carton.packedAt)],
    ["Total units", carton.totalUnits], ["Total SKUs", carton.totalSkuCount], ["Total batches", new Set(carton.lines.map((l) => l.productionBatchId)).size],
    ["Destination", carton.destinationNameSnapshot || destination?.name], ["Delivery location", carton.locationLabelSnapshot || location?.label],
    ["Reserved by", carton.reservedBy], ["Reserved", when(carton.reservedAt)], ["Dispatched by", carton.dispatchedBy], ["Dispatched", when(carton.dispatchedAt)],
    ["Delivered", when(carton.deliveredAt)], ["Transport provider", carton.transportProvider], ["Tracking / LR number", carton.trackingNumber],
    ["Vehicle number", carton.vehicleNumber], ["Driver name", carton.driverName], ["Driver phone", carton.driverPhone],
    ["Dispatch notes", carton.dispatchNotes], ["Packing notes", carton.packingNotes],
  ];
  return <Modal title={`Carton ${carton.code}`} onClose={onClose} width={900}>
    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 14 }}><b>Complete carton traceability</b><Pill text={carton.status} tone={carton.status === "Packed" ? "good" : carton.status === "Reserved" ? "warn" : "blue"} /></div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginBottom: 18 }}>{fields.map(([label, val]) => <div key={label} style={{ padding: 8, background: "#F7F8FA", borderRadius: 5 }}><div style={{ fontSize: 9.5, color: colors.SLATE, textTransform: "uppercase", fontWeight: 700 }}>{label}</div><div style={{ fontSize: 12, marginTop: 3 }}>{value(val)}</div></div>)}</div>
    <h3 style={{ fontSize: 14 }}>Carton contents</h3>
    <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}><thead><tr>{["Product line","Product / Flavour","Pack size","SKU","Retail barcode","Production batch","Batch code","Quantity"].map((h) => <th key={h} style={{ textAlign: "left", padding: 6, borderBottom: `1px solid ${colors.LINE}` }}>{h}</th>)}</tr></thead><tbody>{carton.lines.map((l, i) => {const sku=store.products.find(s=>s.id===(l.skuId||l.productId)),line=store.productLines.find(x=>x.id===(l.productLineId||sku?.productLineId||sku?.line_id));return <tr key={`${l.productionBatchId}-${i}`}><td style={{ padding: 6 }}>{value(line?.name||l.productLineSnapshot)}</td><td>{l.productNameSnapshot}{l.flavourSnapshot&&l.flavourSnapshot!==l.productNameSnapshot?` / ${l.flavourSnapshot}`:""}</td><td>{l.sizeSnapshot}</td><td>{value(l.skuCodeSnapshot||sku?.skuCode)}</td><td>{value(l.retailBarcode)}</td><td>{l.productionBatchId}</td><td>{l.batchCodeSnapshot}</td><td>{l.quantity}</td></tr>})}</tbody></table></div>
    <h3 style={{ fontSize: 14, marginTop: 18 }}>Activity timeline</h3>
    {!carton.activityHistory.length ? <div style={{ color: colors.SLATE, fontSize: 12 }}>No activity recorded for this legacy carton.</div> : carton.activityHistory.map((event) => <div key={event.id} style={{ borderLeft: `2px solid ${colors.BLUE}`, padding: "0 0 14px 12px" }}><div style={{ fontSize: 10.5, color: colors.SLATE }}>{when(event.timestamp)}</div><div style={{ fontSize: 12.5, fontWeight: 600 }}>{event.message}</div><div style={{ fontSize: 11, color: colors.SLATE }}>{event.action} · {event.actorName || "Unknown"}</div></div>)}
  </Modal>;
}
