export const DESTINATION_CATEGORIES = [
  { key: "Corporate Office", hint: "Company offices receiving samples, employee kits, or bulk supply." },
  { key: "Exhibition", hint: "Expos, trade shows, stalls, and temporary event locations." },
  { key: "Sample", hint: "PR recipients, influencers, buyers, and prospective customers." },
  { key: "Local Store", hint: "Retail shops, supermarkets, and local stockists." },
  { key: "E-commerce", hint: "Amazon, Flipkart, own website, or online marketplace fulfilment." },
  { key: "Distributor", hint: "Distribution partners and regional distributors." },
  { key: "Retail Chain", hint: "Multi-location retail partners." },
  { key: "Event Venue", hint: "Venues receiving stock for workshops, events, or activations." },
  { key: "Customer", hint: "Direct customer delivery destinations." },
  { key: "Other", hint: "Any destination not covered by the available categories." },
];

export const DESTINATION_STATUSES = ["Active", "Inactive"];
export const LOCATION_STATUSES = ["Active", "Inactive"];

export const emptyLocation = () => ({
  label: "", addressLine1: "", addressLine2: "", landmark: "", city: "", state: "",
  pincode: "", country: "India", contactPerson: "", contactPhone: "", contactEmail: "",
  deliveryInstructions: "", isDefault: true, status: "Active",
});

export const emptyDestination = () => ({
  destinationCode: "", name: "", category: DESTINATION_CATEGORIES[0].key, status: "Active",
  contactPerson: "", contactPhone: "", contactEmail: "", notes: "", locations: [emptyLocation()],
});
