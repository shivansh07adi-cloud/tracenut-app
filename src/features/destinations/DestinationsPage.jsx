import React, { useEffect, useMemo, useState } from "react";
import { DESTINATION_CATEGORIES } from "./destinationConstants";
import { filterAndSortDestinations } from "./destinationUtils";
import DestinationForm from "./DestinationForm";
import DestinationList from "./DestinationList";
import DestinationDetails from "./DestinationDetails";

export default function DestinationsPage({ destinations, actions, references, locationReferences, ui }) {
  const { Card, Button, inputStyle, colors, isMobile } = ui;
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [selectedId, setSelectedId] = useState(destinations[0]?.id || null);
  const [editing, setEditing] = useState(undefined);
  useEffect(() => {
    if (!destinations.some((d) => d.id === selectedId)) setSelectedId(destinations[0]?.id || null);
  }, [destinations, selectedId]);
  const results = useMemo(() => filterAndSortDestinations(destinations, { search, category, status, sortBy }), [destinations, search, category, status, sortBy]);
  const selected = destinations.find((d) => d.id === selectedId) || null;
  const save = (draft) => { if (editing?.id) actions.updateDestination(editing.id, draft); else actions.addDestination(draft); setEditing(undefined); };

  return <div className="destinations-page module-page">
    <div className="module-page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}><div><div className="module-page-title" style={{ fontSize: 24, fontWeight: 800 }}>Destinations</div><div className="module-page-description" style={{ fontSize: 13, color: colors.SLATE }}>Manage dispatch entities and their physical delivery locations.</div></div><Button kind="primary" onClick={() => setEditing(null)}>+ Add destination</Button></div>
    {editing !== undefined && <Card className="destination-form-card" style={{ marginBottom: 16 }}><DestinationForm destination={editing} destinations={destinations} onSave={save} onCancel={() => setEditing(undefined)} ui={ui} /></Card>}
    <Card className="destination-filter-card" style={{ marginBottom: 14 }}><div className="destination-filter-grid" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "2fr 1fr 1fr 1fr", gap: 8 }}>
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, name, location, city, or pincode" style={inputStyle} />
      <select value={category} onChange={(e) => setCategory(e.target.value)} style={inputStyle}><option value="">All categories</option>{DESTINATION_CATEGORIES.map((c) => <option key={c.key}>{c.key}</option>)}</select>
      <select value={status} onChange={(e) => setStatus(e.target.value)} style={inputStyle}><option value="">All statuses</option><option>Active</option><option>Inactive</option></select>
      <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={inputStyle}><option value="name">Name A–Z</option><option value="code">Code A–Z</option><option value="recent">Recently updated</option></select>
    </div></Card>
    <div className="destination-workspace" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1fr) minmax(380px, 1fr)", gap: 16 }}>
      <DestinationList destinations={results} selectedId={selectedId} onSelect={setSelectedId} onEdit={setEditing} onToggleStatus={actions.toggleDestinationStatus} onDelete={actions.deleteDestination} references={references} ui={ui} />
      <DestinationDetails destination={selected} references={references} locationReferences={locationReferences} actions={actions} ui={ui} />
    </div>
  </div>;
}
