export const isValidPincode = (value) => !value || /^[1-9][0-9]{5}$/.test(value.trim());
export const isValidDestinationCode = (value) => /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(value.trim());

export function validateDestination(draft, destinations, editingId = null) {
  const errors = {};
  const code = draft.destinationCode.trim().toUpperCase();
  if (!code) errors.destinationCode = "Destination code is required.";
  else if (!isValidDestinationCode(code)) errors.destinationCode = "Use uppercase letters, numbers, and hyphens only.";
  else if (destinations.some((d) => d.id !== editingId && (d.destinationCode || "").toUpperCase() === code)) errors.destinationCode = "Destination code already exists.";
  if (!draft.name.trim()) errors.name = "Name is required.";
  if (!draft.category) errors.category = "Category is required.";
  if (!draft.locations?.length) errors.locations = "At least one location is required.";
  return errors;
}

export function validateLocation(draft, locations, editingId = null) {
  const errors = {};
  const label = draft.label.trim().toLowerCase();
  if (!label) errors.label = "Location label is required.";
  else if (locations.some((l) => l.id !== editingId && l.label.trim().toLowerCase() === label)) errors.label = "Location label already exists for this destination.";
  if (!isValidPincode(draft.pincode || "")) errors.pincode = "Enter a valid six-digit Indian pincode.";
  return errors;
}
