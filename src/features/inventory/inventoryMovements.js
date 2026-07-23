import { calculateAvailableStock, normalizeMaterial } from "./inventoryUtils.js";
import { UNASSIGNED_WAREHOUSE } from "./inventoryConstants.js";

const movementId = () => `MOV-${Math.random().toString(36).slice(2, 9).toUpperCase()}`;
const WHOLE_UNITS = new Set(["pcs", "piece", "pieces", "unit", "units"]);
export function normalizeInventoryQuantity(value, unitOfMeasure = "") {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return 0;
  if (WHOLE_UNITS.has(String(unitOfMeasure).trim().toLowerCase())) return Math.round(number);
  return Math.round((number + Number.EPSILON) * 1e6) / 1e6;
}
export function formatInventoryQuantity(value, unitOfMeasure = "") {
  return String(normalizeInventoryQuantity(value, unitOfMeasure));
}
export function createStockMovement(store, request, actor) {
  const unitOfMeasure = request.unitOfMeasure || "units";
  const movement = { id: movementId(), itemType: request.itemType || "FinishedGood", itemId: request.itemId, itemNameSnapshot: request.itemNameSnapshot || "Finished goods", lotId: request.lotId || null, warehouseId: request.warehouseId || UNASSIGNED_WAREHOUSE, movementType: request.movementType, quantity: normalizeInventoryQuantity(request.quantity, unitOfMeasure), unitOfMeasure, direction: request.direction, balanceBefore: request.balanceBefore ?? null, balanceAfter: request.balanceAfter ?? null, relatedProductionBatchId: request.relatedProductionBatchId || null, relatedCartonId: request.relatedCartonId || null, relatedDispatchId: request.relatedDispatchId || null, reason: request.reason || "", actorId: actor?.id || null, actorName: actor?.name || "Unknown", actorRole: actor?.role || "", timestamp: new Date().toISOString(), metadata: request.metadata || {} };
  store.stockMovements.unshift(movement);
  if(Array.isArray(store.activity))store.activity.unshift({id:`ACT-${movement.id}`,time:movement.timestamp,user:movement.actorName,action:movement.movementType.replaceAll("_"," "),detail:`${formatInventoryQuantity(movement.quantity, movement.unitOfMeasure)} ${movement.unitOfMeasure} ${movement.itemNameSnapshot}${movement.reason?` — ${movement.reason}`:""}`,tag:"inventory",relatedRecordId:movement.id});
  return movement;
}
export function getInventoryBalances(store, itemType, itemId) { return (store.inventoryBalances || []).filter((b) => (!itemType || b.itemType === itemType) && (!itemId || b.itemId === itemId)); }
export function getBalanceForItem(store, itemType, itemId, warehouseId = UNASSIGNED_WAREHOUSE, lotId = null) { return getInventoryBalances(store, itemType, itemId).find((b) => b.warehouseId === warehouseId && (b.lotId || null) === (lotId || null)); }

export function applyInventoryMutation(store, request, actor) {
  const { itemType = "Material", itemId, warehouseId = UNASSIGNED_WAREHOUSE, lotId = null, quantity, direction, movementType, reason = "", metadata = {} } = request;
  const unitOfMeasure = request.unitOfMeasure || "units";
  const qty = normalizeInventoryQuantity(quantity, unitOfMeasure); if (!itemId || !Number.isFinite(qty) || qty <= 0) return { error: "Quantity must be greater than zero." };
  let balance = getBalanceForItem(store, itemType, itemId, warehouseId, lotId);
  if (!balance) { balance = { id: `BAL-${Math.random().toString(36).slice(2, 9).toUpperCase()}`, itemType, itemId, warehouseId, lotId, onHand: 0, reserved: 0, pendingInspection: 0, quarantined: 0, rejected: 0, damaged: 0, available: 0, unitOfMeasure: request.unitOfMeasure || "pcs", updatedAt: new Date().toISOString() }; store.inventoryBalances.push(balance); }
  const before = Number(balance.onHand || 0); const reservedBefore = Number(balance.reserved || 0);
  if (direction === "IN") balance.onHand += qty;
  else if (direction === "OUT" || direction === "ADJUSTMENT" && request.adjustmentDirection === "OUT") { if (calculateAvailableStock(balance) < qty) return { error: "Stock cannot go negative." }; balance.onHand -= qty; }
  else if (direction === "RESERVE") { if (calculateAvailableStock(balance) < qty) return { error: "Insufficient available stock." }; balance.reserved += qty; }
  else if (direction === "RELEASE") { if (balance.reserved < qty) return { error: "Cannot release more than reserved." }; balance.reserved -= qty; }
  else if (direction === "ADJUSTMENT" && request.adjustmentDirection === "IN") balance.onHand += qty;
  balance.onHand = normalizeInventoryQuantity(balance.onHand, balance.unitOfMeasure);
  balance.reserved = normalizeInventoryQuantity(balance.reserved, balance.unitOfMeasure);
  balance.available = normalizeInventoryQuantity(calculateAvailableStock(balance), balance.unitOfMeasure); balance.updatedAt = new Date().toISOString();
  const item = itemType === "Material" ? store.rawMaterials.find((m) => m.id === itemId) : store.products.find((p) => p.id === itemId);
  const movement = { id: movementId(), itemType, itemId, itemNameSnapshot: item?.name || item?.productName || item?.flavour || "Item", lotId, warehouseId, movementType, quantity: qty, unitOfMeasure: balance.unitOfMeasure, direction, balanceBefore: before, balanceAfter: balance.onHand, reservedBefore, reservedAfter: balance.reserved, relatedProductionBatchId: request.relatedProductionBatchId || null, relatedCartonId: request.relatedCartonId || null, relatedDispatchId: request.relatedDispatchId || null, reason, actorId: actor?.id || null, actorName: actor?.name || "Unknown", actorRole: actor?.role || "", timestamp: balance.updatedAt, metadata };
  store.stockMovements.unshift(movement);
  if (Array.isArray(store.activity)) store.activity.unshift({ id: `ACT-${movement.id}`, time: movement.timestamp, user: movement.actorName, action: movementType.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()), detail: `${direction} ${formatInventoryQuantity(qty, movement.unitOfMeasure)} ${movement.unitOfMeasure} ${movement.itemNameSnapshot}${warehouseId === UNASSIGNED_WAREHOUSE ? " (unassigned warehouse)" : ` at ${warehouseId}`}${reason ? ` — ${reason}` : ""}`, tag: "inventory", relatedRecordId: movement.id });
  if (itemType === "Material") store.rawMaterials = store.rawMaterials.map((m) => m.id === itemId ? normalizeMaterial({ ...m, stock: getInventoryBalances(store, "Material", itemId).reduce((n, b) => n + b.onHand, 0) }) : m);
  return { success: true, balance, movement };
}

export const applyStockReceipt = (s, r, a) => applyInventoryMutation(s, { ...r, movementType: "STOCK_RECEIPT", direction: "IN" }, a);
export const reserveStock = (s, r, a) => applyInventoryMutation(s, { ...r, movementType: r.movementType || "PRODUCTION_RESERVED", direction: "RESERVE" }, a);
export const releaseReservedStock = (s, r, a) => applyInventoryMutation(s, { ...r, movementType: r.movementType || "PRODUCTION_RELEASED", direction: "RELEASE" }, a);
export const consumeStock = (s, r, a) => applyInventoryMutation(s, { ...r, movementType: r.movementType || "PRODUCTION_CONSUMED", direction: "OUT" }, a);
export const adjustStock = (s, r, a) => applyInventoryMutation(s, { ...r, movementType: "MANUAL_ADJUSTMENT", direction: "ADJUSTMENT" }, a);
