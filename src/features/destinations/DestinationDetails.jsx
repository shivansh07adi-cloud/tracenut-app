import React from "react";
import ManageLocations from "./ManageLocations";
import { formatDeliveryAddress } from "./destinationUtils";

export default function DestinationDetails({ destination, references, locationReferences, actions, ui }) {
  const { Card, Pill, colors } = ui;
  if (!destination) return <Card className="module-empty-state"><div style={{ padding: 20, textAlign: "center", color: colors.SLATE }}>Select a destination to view details.</div></Card>;
  const refs = references(destination.id);
  return <Card className="destination-details-card">
    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}><div><div style={{ fontSize: 18, fontWeight: 800 }}>{destination.name}</div><div style={{ color: colors.SLATE, fontSize: 12 }}>{destination.destinationCode} · {destination.category}</div></div><Pill text={destination.status} tone={destination.status === "Active" ? "good" : "default"} /></div>
    {(destination.contactPerson || destination.contactPhone || destination.contactEmail) && <div style={{ fontSize: 12, marginBottom: 8 }}>{[destination.contactPerson, destination.contactPhone, destination.contactEmail].filter(Boolean).join(" · ")}</div>}
    {destination.notes && <div style={{ fontSize: 12, color: colors.SLATE, marginBottom: 8 }}>{destination.notes}</div>}
    {refs.referenced && <div style={{ fontSize: 11, color: colors.AMBER, marginBottom: 12 }}>Used by {refs.cartonCount} carton(s) and {refs.dispatchCount} dispatch record(s); deactivate instead of deleting.</div>}
    <ManageLocations destination={destination} locationReferences={locationReferences} actions={actions} ui={ui} formatAddress={formatDeliveryAddress} />
  </Card>;
}
