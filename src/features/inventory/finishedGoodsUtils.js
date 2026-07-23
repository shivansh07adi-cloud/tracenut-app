export function getFinishedGoodsRows(store) {
  return store.batches.map((batch) => {
    const sku = store.products.find((p) => p.id === batch.product_id); const line = store.productLines.find((l) => l.id === (sku?.productLineId || sku?.line_id));
    const cartonLines = store.cartons.flatMap((c) => (c.lines || []).filter((x) => x.productionBatchId === batch.id).map((x) => ({ carton: c, line: x })));
    const by = (statuses) => cartonLines.filter((x) => statuses.includes(x.carton.status)).reduce((n, x) => n + x.line.quantity, 0);
    return { productLine: line?.name || "", skuCode: sku?.skuCode || sku?.code || "", flavour: sku?.flavour || "", packSize: sku?.packSize || sku?.size || "", batchId: batch.id, batchCode: batch.code, warehouseId: batch.warehouse_id || null, produced: Number(batch.qty || 0), available: Number(batch.remaining || 0), packed: by(["Packed", "Sealed"]), reserved: by(["Reserved"]), dispatched: by(["Dispatched", "In Transit", "Delivered"]), damagedRejected: Number(batch.lossQty || 0) };
  });
}
export const reconcileFinishedGoods = (row) => row.available + row.packed + row.reserved + row.dispatched + row.damagedRejected;
