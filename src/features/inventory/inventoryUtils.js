import { UNASSIGNED_WAREHOUSE } from "./inventoryConstants.js";
import { applyOfficialVariantFields } from "./officialRetailBarcodes.js";

const iso = (value) => value || new Date().toISOString();
export const calculateAvailableStock = (balance) => Math.max(0, Number(balance.onHand || 0) - Number(balance.pendingInspection || 0) - Number(balance.quarantined || 0) - Number(balance.rejected || 0) - Number(balance.damaged || 0) - Number(balance.reserved || 0));

export function normalizeProductLine(line) {
  return { ...line, id: line.id, code: line.code || String(line.name || "PL").replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase(), name: line.name || "Unnamed Product Line", description: line.description || "", status: line.status === "Inactive" ? "Inactive" : "Active", createdAt: iso(line.createdAt), updatedAt: iso(line.updatedAt || line.createdAt) };
}

export function normalizeSku(product, productLines) {
  const line = productLines.find((l) => l.id === (product.productLineId || product.line_id));
  const size=product.displayPackSize||product.packSize||product.size||"",match=String(size).match(/^([\d.]+)\s*([A-Za-z]+)$/);
  const normalized = { ...product, id: product.id, productLineId: product.productLineId || product.line_id, line_id: product.line_id || product.productLineId, productLineNameSnapshot: product.productLineNameSnapshot || line?.name || "", productName: product.productName || product.flavour || "Product", flavour: product.flavour || product.productName || "", packSize: size, size, packSizeValue: Number(product.packSizeValue ?? match?.[1] ?? (parseFloat(size) || 0)), packSizeUnit: product.packSizeUnit||match?.[2]||"g", displayPackSize:size, skuCode: product.skuCode || product.sku || `LEGACY-${product.id}`, retailBarcode: String(product.retailBarcode||product.barcode||product.ean13||""), lotCodePrefix: String(product.lotCodePrefix ?? product.code ?? ""), code: String(product.code ?? product.lotCodePrefix ?? ""), unitWeight: product.unitWeight ?? (parseFloat(size) || 0), unitWeightUom: product.unitWeightUom || (String(size).toLowerCase().includes("kg") ? "kg" : "g"), unitsPerInnerPack:Number(product.unitsPerInnerPack||0),unitsPerShippingCarton:Number(product.unitsPerShippingCarton||0), status: product.status === "Inactive" ? "Inactive" : "Active", createdAt: iso(product.createdAt), updatedAt: iso(product.updatedAt || product.createdAt) };
  return applyOfficialVariantFields(normalized,line?.name);
}

export function normalizeMaterial(material) {
  const packaging = /foil|box|packet|sticker|carton/i.test(material.name || "");
  const category = material.category || (/sticker/i.test(material.name || "") ? "Label and Sticker" : packaging ? "Primary Packaging" : "Ingredient");
  return { ...material, id: material.id, materialCode: material.materialCode || material.id, name: material.name || "Unnamed Material", category, unitOfMeasure: material.unitOfMeasure || material.unit || "pcs", unit: material.unit || material.unitOfMeasure || "pcs", applicabilityType: material.applicabilityType || (material.line_id ? "Selected Product Lines" : "All Product Lines"), applicableProductLineIds: material.applicableProductLineIds || (material.line_id ? [material.line_id] : []), applicableSkuIds: material.applicableSkuIds || [], lotTrackingRequired: material.lotTrackingRequired ?? Boolean(material.tracked), expiryTrackingRequired: Boolean(material.expiryTrackingRequired), reorderPoint: Number(material.reorderPoint ?? material.reorderAt ?? 0), reorderAt: Number(material.reorderAt ?? material.reorderPoint ?? 0), minimumStock: Number(material.minimumStock || 0), maximumStock: Number(material.maximumStock || 0), status: material.status === "Inactive" ? "Inactive" : "Active", defaultSupplier: material.defaultSupplier || "", storageConditions: material.storageConditions || "", createdAt: iso(material.createdAt), updatedAt: iso(material.updatedAt || material.createdAt) };
}

export function normalizeInventoryState(store) {
  const productLines = (store.productLines || []).map(normalizeProductLine);
  let products = (store.products || []).map((p) => normalizeSku(p, productLines));
  const existingMasters=store.productMasters||[];const productMasters=[...existingMasters];
  products=products.map(s=>{let master=productMasters.find(p=>p.id===s.productId);if(!master)master=productMasters.find(p=>p.productLineId===s.productLineId&&(p.name||"").toLowerCase()===(s.productName||s.flavour||"").toLowerCase());if(!master){master={id:`PRODUCT-${s.id}`,productLineId:s.productLineId,name:s.productName||s.flavour||"Product",flavour:s.flavour||"",description:"",status:s.status,createdAt:s.createdAt,updatedAt:s.updatedAt};productMasters.push(master);}return{...s,productId:master.id,productName:master.name,flavour:master.flavour||s.flavour};});
  const rawMaterials = (store.rawMaterials || []).map(normalizeMaterial);
  const inventoryBalances = [...(store.inventoryBalances || [])]; const stockMovements = [...(store.stockMovements || [])];
  rawMaterials.forEach((m) => {
    const exists = inventoryBalances.some((b) => b.itemType === "Material" && b.itemId === m.id);
    if (!exists && Number(m.stock || 0) !== 0) {
      const updatedAt = m.updatedAt || new Date().toISOString();
      inventoryBalances.push({ id: `BAL-${m.id}-${UNASSIGNED_WAREHOUSE}`, itemType: "Material", itemId: m.id, warehouseId: UNASSIGNED_WAREHOUSE, lotId: null, onHand: Number(m.stock || 0), reserved: 0, pendingInspection: 0, quarantined: 0, rejected: 0, damaged: 0, available: Number(m.stock || 0), unitOfMeasure: m.unitOfMeasure, updatedAt });
      if (!stockMovements.some((x) => x.movementType === "OPENING_BALANCE" && x.itemId === m.id)) stockMovements.push({ id: `MOV-OPEN-${m.id}`, itemType: "Material", itemId: m.id, itemNameSnapshot: m.name, lotId: null, warehouseId: UNASSIGNED_WAREHOUSE, movementType: "OPENING_BALANCE", quantity: Number(m.stock || 0), unitOfMeasure: m.unitOfMeasure, direction: "IN", balanceBefore: 0, balanceAfter: Number(m.stock || 0), relatedProductionBatchId: null, relatedCartonId: null, relatedDispatchId: null, reason: "Legacy opening balance", actorId: null, actorName: "Unknown", actorRole: "", timestamp: updatedAt, metadata: { inferred: true } });
    }
  });
  (store.batches || []).filter((b) => b.inspected && Number(b.remaining || 0) > 0).forEach((b) => {
    if (!inventoryBalances.some((x) => x.itemType === "FinishedGood" && x.lotId === b.id)) {
      inventoryBalances.push({ id: `BAL-FG-${b.id}`, itemType: "FinishedGood", itemId: b.product_id, warehouseId: b.warehouse_id || UNASSIGNED_WAREHOUSE, lotId: b.id, onHand: Number(b.remaining || 0), reserved: 0, pendingInspection: 0, quarantined: 0, rejected: 0, damaged: 0, available: Number(b.remaining || 0), unitOfMeasure: "units", updatedAt: b.createdAt || new Date().toISOString() });
      if (!stockMovements.some((x) => x.movementType === "OPENING_BALANCE" && x.lotId === b.id)) stockMovements.push({ id: `MOV-OPEN-FG-${b.id}`, itemType: "FinishedGood", itemId: b.product_id, itemNameSnapshot: "Finished goods", lotId: b.id, warehouseId: b.warehouse_id || UNASSIGNED_WAREHOUSE, movementType: "OPENING_BALANCE", quantity: Number(b.remaining || 0), unitOfMeasure: "units", direction: "IN", balanceBefore: 0, balanceAfter: Number(b.remaining || 0), relatedProductionBatchId: b.id, relatedCartonId: null, relatedDispatchId: null, reason: "Legacy finished-goods opening balance", actorId: null, actorName: "Unknown", actorRole: "", timestamp: b.createdAt || null, metadata: { inferred: true } });
    }
  });
  inventoryBalances.forEach((b) => { b.pendingInspection = Number(b.pendingInspection || 0); b.quarantined = Number(b.quarantined || 0); b.rejected = Number(b.rejected || 0); b.damaged = Number(b.damaged || 0); b.reserved = Number(b.reserved || 0); b.available = calculateAvailableStock(b); });
  return { ...store, productLines, productMasters, products, rawMaterials, inventoryBalances, stockMovements, stockReceipts: store.stockReceipts || [], finishedGoodsBalances: store.finishedGoodsBalances || [] };
}
