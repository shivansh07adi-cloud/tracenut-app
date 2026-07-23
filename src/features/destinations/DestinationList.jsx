import React from "react";

export default function DestinationList({ destinations, selectedId, onSelect, onEdit, onToggleStatus, onDelete, references, ui }) {
  const { Card, Button, Pill, colors } = ui;
  if (!destinations.length) return <Card className="module-empty-state"><div style={{ padding: 24, textAlign: "center", color: colors.SLATE }}><strong>No destinations match these filters.</strong><div>Adjust the search or category filters to see more results.</div></div></Card>;
  return <div className="destination-list" style={{ display: "grid", gap: 10 }}>{destinations.map((d) => {
    const refs = references(d.id);
    return <Card className={`destination-list-card ${selectedId === d.id ? "is-selected" : ""}`} key={d.id} style={{ border: selectedId === d.id ? `1px solid ${colors.BLUE}` : undefined }}>
      <div className="destination-card-layout" style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <button onClick={() => onSelect(d.id)} style={{ textAlign: "left", border: 0, padding: 0, background: "none", cursor: "pointer", flex: 1 }}>
          <div style={{ display: "flex", gap: 7, alignItems: "center", marginBottom: 4 }}><strong>{d.name}</strong><Pill text={d.status} tone={d.status === "Active" ? "good" : "default"} /></div>
          <div style={{ fontSize: 11.5, color: colors.SLATE }}>{d.destinationCode} · {d.category} · {d.locations.length} location{d.locations.length === 1 ? "" : "s"}{refs.referenced ? ` · ${refs.cartonCount + refs.dispatchCount} reference(s)` : ""}</div>
        </button>
        <div className="destination-card-actions" style={{ display: "flex", gap: 5, alignItems: "start" }}><Button onClick={() => onEdit(d)}>Edit</Button><Button onClick={() => onToggleStatus(d.id)}>{d.status === "Active" ? "Deactivate" : "Activate"}</Button><Button disabled={refs.referenced} onClick={() => onDelete(d.id)}>Delete</Button></div>
      </div>
    </Card>;
  })}</div>;
}
