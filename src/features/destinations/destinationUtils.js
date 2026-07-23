function timestamp(value) {
  return value || new Date().toISOString();
}

export function normalizeLocation(location, destinationId, index = 0) {
  const createdAt = timestamp(location.createdAt);
  return {
    ...location,
    id: location.id,
    destinationId: location.destinationId || destinationId,
    label: location.label || `Location ${index + 1}`,
    addressLine1: location.addressLine1 ?? location.address ?? "",
    addressLine2: location.addressLine2 || "",
    landmark: location.landmark || "",
    city: location.city || "",
    state: location.state || "",
    pincode: location.pincode || "",
    country: location.country || "India",
    contactPerson: location.contactPerson || "",
    contactPhone: location.contactPhone || "",
    contactEmail: location.contactEmail || "",
    deliveryInstructions: location.deliveryInstructions || "",
    isDefault: Boolean(location.isDefault),
    status: location.status === "Inactive" ? "Inactive" : "Active",
    createdAt,
    updatedAt: timestamp(location.updatedAt || createdAt),
  };
}

export function enforceDefaultLocation(locations) {
  const active = locations.filter((l) => l.status === "Active");
  if (!active.length) return locations.map((l) => ({ ...l, isDefault: false }));
  const chosen = active.find((l) => l.isDefault) || active[0];
  return locations.map((l) => ({ ...l, isDefault: l.id === chosen.id }));
}

export function normalizeDestination(destination) {
  const createdAt = timestamp(destination.createdAt);
  const locations = enforceDefaultLocation((destination.locations || []).map((l, i) => normalizeLocation(l, destination.id, i)));
  return {
    ...destination,
    id: destination.id,
    destinationCode: (destination.destinationCode || destination.code || destination.id || "").toUpperCase(),
    name: destination.name || "Unnamed destination",
    category: destination.category || "Other",
    status: destination.status === "Inactive" ? "Inactive" : "Active",
    contactPerson: destination.contactPerson || "",
    contactPhone: destination.contactPhone || "",
    contactEmail: destination.contactEmail || "",
    notes: destination.notes || "",
    locations,
    createdAt,
    updatedAt: timestamp(destination.updatedAt || createdAt),
  };
}

export const normalizeDestinations = (destinations = []) => destinations.map(normalizeDestination);

export function destinationReferences(store, destinationId) {
  const cartonCount = store.cartons.filter((c) => c.reserved_destination_id === destinationId).length;
  const dispatchCount = store.dispatches.filter((d) => d.destination_id === destinationId).length;
  return { cartonCount, dispatchCount, referenced: cartonCount + dispatchCount > 0 };
}

export function locationReferences(store, locationId) {
  const cartonCount = store.cartons.filter((c) => c.reserved_location_id === locationId).length;
  const dispatchCount = store.dispatches.filter((d) => d.location_id === locationId).length;
  return { cartonCount, dispatchCount, referenced: cartonCount + dispatchCount > 0 };
}

export function formatDeliveryAddress(location) {
  if (!location) return "";
  return [location.addressLine1 || location.address, location.addressLine2, location.landmark, location.city, location.state, location.pincode, location.country]
    .filter(Boolean).join(", ");
}

export function makeDispatchSnapshot(destination, location) {
  const contact = location?.contactPerson || destination?.contactPerson || "";
  const phone = location?.contactPhone || destination?.contactPhone || "";
  const email = location?.contactEmail || destination?.contactEmail || "";
  return {
    destination_name_snapshot: destination?.name || "",
    destination_code_snapshot: destination?.destinationCode || "",
    location_label_snapshot: location?.label || "",
    delivery_address_snapshot: formatDeliveryAddress(location),
    destination_contact_snapshot: [contact, phone, email].filter(Boolean).join(" · "),
  };
}

export function filterAndSortDestinations(destinations, { search, category, status, sortBy }) {
  const needle = search.trim().toLowerCase();
  const filtered = destinations.filter((d) => {
    const haystack = [d.destinationCode, d.name, d.category, ...d.locations.flatMap((l) => [l.label, l.city, l.state, l.pincode])].join(" ").toLowerCase();
    return (!needle || haystack.includes(needle)) && (!category || d.category === category) && (!status || d.status === status);
  });
  return filtered.sort((a, b) => {
    if (sortBy === "code") return a.destinationCode.localeCompare(b.destinationCode);
    if (sortBy === "recent") return (b.updatedAt || "").localeCompare(a.updatedAt || "");
    return a.name.localeCompare(b.name);
  });
}
