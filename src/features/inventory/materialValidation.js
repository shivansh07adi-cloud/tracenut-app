import { APPLICABILITY_TYPES, MATERIAL_CATEGORIES } from "./inventoryConstants.js";

export const isValidMaterialCode = (value) => /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(String(value || "").trim());

export function validateMaterial(values, materials, editingId = null) {
  const errors = {}; const code = values.materialCode.trim().toUpperCase();
  if (!values.name.trim()) errors.name = "Material name is required.";
  if (!code) errors.materialCode = "Material code is required.";
  else if (!isValidMaterialCode(code)) errors.materialCode = "Use uppercase letters, numbers, and hyphens only.";
  else if (materials.some((m) => m.id !== editingId && String(m.materialCode || "").toUpperCase() === code)) errors.materialCode = "Material code already exists.";
  if (!MATERIAL_CATEGORIES.includes(values.category)) errors.category = "Select a category.";
  if (!values.status) errors.status = "Select a status.";
  if (!values.unitOfMeasure) errors.unitOfMeasure = "Unit of measure is required.";
  if (!APPLICABILITY_TYPES.includes(values.applicabilityType)) errors.applicabilityType = "Select where this material is used.";
  if (values.applicabilityType === "Selected Product Lines" && !values.applicableProductLineIds.length) errors.applicableProductLineIds = "Select at least one product line.";
  if (values.applicabilityType === "Selected SKUs" && !values.applicableSkuIds.length) errors.applicableSkuIds = "Select at least one SKU.";
  for (const field of ["reorderPoint", "minimumStock", "maximumStock"]) if (Number(values[field]) < 0) errors[field] = "Cannot be negative.";
  if (Number(values.maximumStock) < Number(values.minimumStock)) errors.maximumStock = "Maximum stock cannot be lower than minimum stock.";
  return errors;
}
