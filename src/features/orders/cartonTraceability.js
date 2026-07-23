export const CARTON_ACTIONS = Object.freeze([
  "CARTON_CREATED", "PRODUCT_ADDED", "PRODUCT_QUANTITY_UPDATED", "PRODUCT_REMOVED", "CARTON_SEALED",
  "WAREHOUSE_ASSIGNED", "RESERVATION_CREATED", "RESERVATION_UPDATED", "RESERVATION_CANCELLED",
  "CARTON_DISPATCHED", "CARTON_DELIVERED", "CARTON_RETURNED", "CARTON_CANCELLED", "LABEL_PRINTED",
]);

export const CARTON_TRANSITIONS = Object.freeze({
  Packing: ["Packed", "Cancelled"], Packed: ["Reserved", "Cancelled"], Reserved: ["Packed", "Dispatched", "Cancelled"],
  Dispatched: ["In Transit", "Returned"], "In Transit": ["Delivered", "Returned"], Delivered: ["Returned"], Returned: [], Cancelled: [],
});

export const canTransitionCarton = (from, to) => (CARTON_TRANSITIONS[from] || []).includes(to);

export function cartonActivity(cartonId, action, message, actor, metadata = {}, timestamp = new Date().toISOString()) {
  return { id: `CA-${Math.random().toString(36).slice(2, 9).toUpperCase()}`, cartonId, action, message, actorId: actor?.id || null, actorName: actor?.name || "Unknown", timestamp, metadata };
}

export function normalizeCartonTraceability(carton) {
  const history = Array.isArray(carton.activityHistory) ? [...carton.activityHistory] : [];
  if (!history.length && carton.createdAt) history.push({ id: `LEGACY-CREATED-${carton.id}`, cartonId: carton.id, action: "CARTON_CREATED", message: "Legacy carton record created", actorId: null, actorName: carton.createdBy || carton.packedBy || "Unknown", timestamp: carton.createdAt, metadata: { inferred: true } });
  if (!history.some((e) => e.action === "CARTON_SEALED") && carton.packedAt) history.push({ id: `LEGACY-SEALED-${carton.id}`, cartonId: carton.id, action: "CARTON_SEALED", message: "Legacy carton record packed", actorId: null, actorName: carton.packedBy || "Unknown", timestamp: carton.packedAt, metadata: { inferred: true } });
  if (!history.some((e) => e.action === "CARTON_DISPATCHED") && carton.dispatchedAt) history.push({ id: `LEGACY-DISPATCHED-${carton.id}`, cartonId: carton.id, action: "CARTON_DISPATCHED", message: "Legacy carton record dispatched", actorId: null, actorName: carton.dispatchedBy || "Unknown", timestamp: carton.dispatchedAt, metadata: { inferred: true } });
  return { ...carton, activityHistory: history.sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || "")) };
}

export function appendCartonActivity(carton, entry) {
  return { ...carton, activityHistory: [entry, ...(carton.activityHistory || [])] };
}
