export const OFFICIAL_RETAIL_BARCODES = Object.freeze({
  "Korean BBQ|22g": { retailBarcode: "8908030723130", lotCodePrefix: "130" },
  "Korean BBQ|25g": { retailBarcode: "8908030723017", lotCodePrefix: "017" },
  "Lemon Sriracha|22g": { retailBarcode: "8908030723123", lotCodePrefix: "123" },
  "Lemon Sriracha|25g": { retailBarcode: "8908030723024", lotCodePrefix: "024" },
  "Peanut Butter|22g": { retailBarcode: "8908030723116", lotCodePrefix: "116" },
  "Peanut Butter|25g": { retailBarcode: "8908030723031", lotCodePrefix: "031" },
  "Truffle & Parmesan|22g": { retailBarcode: "8908030723147", lotCodePrefix: "147" },
  "Truffle & Parmesan|25g": { retailBarcode: "8908030723000", lotCodePrefix: "000" },
});

export function isValidRetailEan13(value) {
  const code = String(value || "").trim();
  if (!/^\d{13}$/.test(code)) return false;
  const sum = code.slice(0, 12).split("").reduce((n, digit, index) => n + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10) === code[12];
}

export function officialVariant(flavour, size) {
  return OFFICIAL_RETAIL_BARCODES[`${flavour}|${size}`] || null;
}

export function applyOfficialVariantFields(product, productLineName = "Makhana") {
  if (productLineName !== "Makhana") return { ...product };
  const official = officialVariant(product.flavour, product.size);
  if (!official) return { ...product };
  return { ...product, retailBarcode: product.retailBarcode || official.retailBarcode, lotCodePrefix: String(product.lotCodePrefix || official.lotCodePrefix), code: String(product.code || product.lotCodePrefix || official.lotCodePrefix) };
}

export function validateOfficialBarcodeMapping() {
  const entries = Object.values(OFFICIAL_RETAIL_BARCODES);
  return entries.every((entry) => isValidRetailEan13(entry.retailBarcode) && /^\d{3}$/.test(entry.lotCodePrefix))
    && new Set(entries.map((entry) => entry.retailBarcode)).size === entries.length;
}
