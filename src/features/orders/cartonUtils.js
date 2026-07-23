import { normalizeCartonTraceability } from "./cartonTraceability";

export function normalizeCarton(carton, store) {
  if (Array.isArray(carton.lines)) return normalizeCartonTraceability({ ...carton, totalUnits: carton.totalUnits ?? carton.lines.reduce((n, l) => n + l.quantity, 0), totalSkuCount: carton.totalSkuCount ?? new Set(carton.lines.map((l) => l.productId)).size });
  const batch = store.batches.find((b) => b.id === carton.batch_id);
  const product = store.products.find((p) => p.id === batch?.product_id);
  const quantity = carton.qty ?? carton.quantity ?? 0;
  return normalizeCartonTraceability({
    ...carton,
    status: carton.status === "Sealed" ? "Packed" : carton.status,
    lines: batch && product ? [{
      productId: product.id, skuId: product.id, retailBarcode: product.retailBarcode || product.barcode || product.ean13 || batch.originalEan13 || batch.ean13 || "",
      productNameSnapshot: store.productLines.find((l) => l.id === product.line_id)?.name || "Product",
      flavourSnapshot: product.flavour, sizeSnapshot: product.size, productionBatchId: batch.id,
      productLineId: product.productLineId || product.line_id, warehouseId: carton.warehouse_id || null, skuCodeSnapshot: product.skuCode || product.code,
      batchCodeSnapshot: batch.code, quantity,
    }] : [],
    totalUnits: quantity,
    totalSkuCount: product ? 1 : 0,
  });
}

export const productRetailBarcode = (product) => String(product.retailBarcode || product.barcode || product.ean13 || "").trim();

export function cartonCode(cartons, date = new Date()) {
  const year = date.getFullYear();
  const prefix = `CTN-${year}-`;
  const highest = cartons.reduce((max, c) => c.code?.startsWith(prefix) ? Math.max(max, Number(c.code.slice(prefix.length)) || 0) : max, 0);
  return `${prefix}${String(highest + 1).padStart(6, "0")}`;
}
