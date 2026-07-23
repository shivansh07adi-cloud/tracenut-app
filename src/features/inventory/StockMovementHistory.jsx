import React from "react";
import { formatInventoryQuantity } from "./inventoryMovements.js";
export default function StockMovementHistory({ material, movements, onClose, ui }) {
  const { Modal, colors } = ui;
  return <Modal title={`Stock history — ${material.name}`} onClose={onClose} width={820}>
    {!movements.length ? <div style={{ color: colors.SLATE }}>No movements recorded.</div> : <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}><thead><tr>{["Time","Movement","Direction","Quantity","Before","After","Warehouse","Actor","Reason"].map((h) => <th key={h} style={{ textAlign: "left", padding: 7, borderBottom: `1px solid ${colors.LINE}` }}>{h}</th>)}</tr></thead><tbody>{movements.map((m) => <tr key={m.id}><td style={{ padding: 7 }}>{m.timestamp ? new Date(m.timestamp).toLocaleString("en-IN") : "—"}</td><td>{m.movementType}</td><td>{m.direction}</td><td>{formatInventoryQuantity(m.quantity,m.unitOfMeasure)} {m.unitOfMeasure}</td><td>{m.balanceBefore==null?"—":formatInventoryQuantity(m.balanceBefore,m.unitOfMeasure)}</td><td>{m.balanceAfter==null?"—":formatInventoryQuantity(m.balanceAfter,m.unitOfMeasure)}</td><td>{m.warehouseId}</td><td>{m.actorName}</td><td>{m.reason || "—"}</td></tr>)}</tbody></table></div>}
  </Modal>;
}
