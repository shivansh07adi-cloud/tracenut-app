import React, { useState, useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import DestinationsPage from "./features/destinations/DestinationsPage";
import { DESTINATION_CATEGORIES } from "./features/destinations/destinationConstants";
import { validateDestination, validateLocation } from "./features/destinations/destinationValidation";
import {
  destinationReferences, enforceDefaultLocation, locationReferences, makeDispatchSnapshot,
  normalizeDestination, normalizeDestinations, normalizeLocation,
} from "./features/destinations/destinationUtils";
import CartonPackingPanel from "./features/orders/CartonPackingPanel";
import nutrithyHorizontalLogo from "./assets/branding/nutrithy-horizontal.svg";
import { cartonCode, normalizeCarton } from "./features/orders/cartonUtils";
import { applyOfficialVariantFields, isValidRetailEan13 } from "./features/inventory/officialRetailBarcodes";
import CartonDetails from "./features/orders/CartonDetails";
import { appendCartonActivity, canTransitionCarton, cartonActivity } from "./features/orders/cartonTraceability";
import { normalizeInventoryState } from "./features/inventory/inventoryUtils";
import { adjustStock, applyInventoryMutation, applyStockReceipt, consumeStock, createStockMovement } from "./features/inventory/inventoryMovements";
import StockMovementHistory from "./features/inventory/StockMovementHistory";
import MaterialForm from "./features/inventory/MaterialForm";
import { normalizeMaterial } from "./features/inventory/inventoryUtils";
import { createReceipt, inspectReceipt, resolveQuarantine, disposeRejected } from "./features/inventory/inventoryReceipts";
import ReceiveStockForm from "./features/inventory/ReceiveStockForm";
import IncomingStockPanel from "./features/inventory/IncomingStockPanel";
import QualityInspectionForm from "./features/inventory/QualityInspectionForm";
import ReceiptDetails from "./features/inventory/ReceiptDetails";
import ProductMasterPanel from "./features/inventory/ProductMasterPanel";
import { auditMaster, displayPackSize } from "./features/inventory/productMasterUtils";
import FinishedGoodsPanel from "./features/inventory/FinishedGoodsPanel";
import { addFinishedGoods, normalizeFinishedGoods, transitionFinishedGoods } from "./features/inventory/finishedGoodsLedger";

/* ============================================================
   DESIGN TOKENS — navy/blue, matched to Katana's visual system:
   dark navy chrome, bright blue for primary actions, cool grays
   for surfaces, plain grotesk sans throughout (no serif accent).
   ============================================================ */
const NAVY = "#0F172A";
const NAVY_LIGHT = "#1E293B";
const NAVY_LINE = "#E2E8F0";
const BLUE = "#2563EB";
const BLUE_DARK = "#1D4ED8";
const PAPER = "#F8FAFC";
const INK = "#0F172A";
const SLATE = "#64748B";
const LINE = "#E2E8F0";
const GREEN = "#15803D";
const AMBER = "#B45309";
const RED = "#DC2626";

const FONT_IMPORT = `@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');`;
const SANS = "'Inter', system-ui, sans-serif";

/* Lot code prefix per flavour+size combo — taken from actual barcodes.
   22g: Korean BBQ=130, Lemon Sriracha=123, Peanut Butter=116, Truffle & Parmesan=147
   25g: Korean BBQ=017, Lemon Sriracha=024, Peanut Butter=031, Truffle & Parmesan=000 */
const CODES_BY_FLAVOUR_SIZE = {
  "Korean BBQ":        { "22g": "130", "25g": "017", "500g bulk": "130" },
  "Lemon Sriracha":    { "22g": "123", "25g": "024", "500g bulk": "123" },
  "Peanut Butter":     { "22g": "116", "25g": "031", "500g bulk": "116" },
  "Truffle & Parmesan":{ "22g": "147", "25g": "000", "500g bulk": "147" },
};

function uid(p) {
  return p + "-" + Math.random().toString(36).slice(2, 7).toUpperCase();
}
function now() {
  return new Date().toISOString();
}
function fmtTime(iso) {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function fmtDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function fmtQty(unit, amount) {
  return unit === "kg" ? amount.toFixed(2) : Math.round(amount);
}
function lotPrefix(name) {
  return name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 3);
}

/* ---------- EAN-13 barcode generation ----------
   Real EAN-13 codes (13 numeric digits, valid GS1 check digit) — the same
   kind already printed on physical boxes. Structure of the 12 digits we
   generate (13th is the computed check digit):
     [0:3]  country/company prefix — fixed "890" (matches the existing
            printed boxes, India's GS1 prefix)
     [3:6]  product code — the product's existing 3-digit lot-code prefix
            (e.g. "130" for Korean BBQ 22g), so the barcode itself already
            identifies the flavour+size
     [6:11] serial — 5-digit zero-padded sequence number, unique per
            batch or per carton
     [11]   type flag — "0" for a batch/lot code, "1" for a carton code,
            so a scan can immediately tell which kind of thing was read
     [12]   check digit — standard EAN-13 checksum, so any real barcode
            scanner (not just this app) reads it as valid */
const EAN_PREFIX = "890";

function ean13CheckDigit(digits12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits12[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

function makeEan13({ productCode, serial, typeFlag }) {
  const product3 = String(productCode || "000").replace(/\D/g, "").padStart(3, "0").slice(0, 3);
  const serial5 = String(serial).padStart(5, "0").slice(-5);
  const digits12 = `${EAN_PREFIX}${product3}${serial5}${typeFlag}`;
  return digits12 + ean13CheckDigit(digits12);
}

function isValidEan13(code) {
  if (!/^\d{13}$/.test(code)) return false;
  return ean13CheckDigit(code.slice(0, 12)) === code[12];
}


/* Shared responsive breakpoint — every screen and the nav read from this
   single hook so "mobile" means the same thing everywhere in the app. */
const MOBILE_BREAKPOINT = 900;
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth <= MOBILE_BREAKPOINT : false
  );
  useEffect(() => {
    function handleResize() {
      setIsMobile(window.innerWidth <= MOBILE_BREAKPOINT);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  return isMobile;
}

/* Three-tier viewport read, used only where a drawer/panel needs a
   distinct tablet width (70-80vw) between mobile (100vw) and desktop
   (fixed 520-600px) — everywhere else in the app just uses useIsMobile. */
const TABLET_BREAKPOINT = 1024;
function useViewportTier() {
  const [tier, setTier] = useState(() => {
    if (typeof window === "undefined") return "desktop";
    if (window.innerWidth <= MOBILE_BREAKPOINT) return "mobile";
    if (window.innerWidth <= TABLET_BREAKPOINT) return "tablet";
    return "desktop";
  });
  useEffect(() => {
    function handleResize() {
      if (window.innerWidth <= MOBILE_BREAKPOINT) setTier("mobile");
      else if (window.innerWidth <= TABLET_BREAKPOINT) setTier("tablet");
      else setTier("desktop");
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  return tier;
}

function sortProducts(products) {
  return [...products].sort((a, b) => {
    if (a.flavour === b.flavour) return a.size < b.size ? -1 : a.size > b.size ? 1 : 0;
    return a.flavour < b.flavour ? -1 : 1;
  });
}

/* Every screen that lists products groups the same way: product line
   first (Makhana, Peanuts, …), then flavour A→Z inside the line, then
   sizes inside the flavour — so the same product always sits in the
   same place no matter where you're looking at it from. */
function groupProducts(products) {
  const map = new Map();
  products.forEach((p) => {
    if (!map.has(p.flavour)) map.set(p.flavour, { flavour: p.flavour, code: p.code, sizes: [] });
    map.get(p.flavour).sizes.push(p);
  });
  return Array.from(map.values())
    .sort((a, b) => a.flavour.localeCompare(b.flavour))
    .map((g) => ({ ...g, sizes: [...g.sizes].sort((a, b) => a.size.localeCompare(b.size)) }));
}

/* Group products by product line, then flavour within each line. */
function groupByLine(productLines, products) {
  return [...productLines]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((line) => ({ line, flavourGroups: groupProducts(products.filter((p) => p.line_id === line.id)) }));
}

/* The recipe for a product = its line + size + flavour combination.
   Now that each flavour has its own materials, we match on all three. */
function recipeFor(recipes, product) {
  if (!product) return null;
  return recipes.find((r) => r.line_id === product.line_id && r.size === product.size && (r.flavour === product.flavour || !r.flavour)) || null;
}

/* ---------- seed ---------- */
function seed() {
  const makhanaLine = { id: uid("LINE"), name: "Makhana" };
  const productLines = [makhanaLine];

  const FLAVOURS = ["Korean BBQ", "Lemon Sriracha", "Peanut Butter", "Truffle & Parmesan"];
  const SIZES = ["22g", "25g", "500g bulk"];
  const products = [];
  FLAVOURS.forEach((f) => SIZES.forEach((s) => {
    const code = CODES_BY_FLAVOUR_SIZE[f]?.[s] || "000";
    products.push(applyOfficialVariantFields({ id: uid("PRD"), line_id: makhanaLine.id, flavour: f, size: s, code, lotCodePrefix: code, retailBarcode: "" }));
  }));

    /* flavours: null = used in all flavours of this line
                 [array] = specific flavours only
       Empty foil is used in all flavours (shared packaging).
       Raw Makhana, Empty box, Empty packet, Sticker each have
       their own variant per flavour — seeded here as individual
       materials so stock is tracked separately per flavour. */
    const rawMaterials = [
      // Shared across all flavours — same foil for every variant
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty foil",              unit: "pcs", stock: 3200, reorderAt: 800,  tracked: false, flavours: null },

      // Korean BBQ — flavour-specific materials
      { id: uid("RM"), line_id: makhanaLine.id, name: "Raw Makhana — Korean BBQ",    unit: "kg",  stock: 120, reorderAt: 40,  tracked: true,  flavours: ["Korean BBQ"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty box — Korean BBQ",      unit: "pcs", stock: 160, reorderAt: 120, tracked: false, flavours: ["Korean BBQ"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty packet — Korean BBQ",   unit: "pcs", stock: 1000, reorderAt: 200, tracked: false, flavours: ["Korean BBQ"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Sticker — Korean BBQ",        unit: "pcs", stock: 1450, reorderAt: 250, tracked: false, flavours: ["Korean BBQ"] },

      // Lemon Sriracha — flavour-specific materials
      { id: uid("RM"), line_id: makhanaLine.id, name: "Raw Makhana — Lemon Sriracha",   unit: "kg",  stock: 120, reorderAt: 40,  tracked: true,  flavours: ["Lemon Sriracha"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty box — Lemon Sriracha",     unit: "pcs", stock: 160, reorderAt: 120, tracked: false, flavours: ["Lemon Sriracha"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty packet — Lemon Sriracha",  unit: "pcs", stock: 1025, reorderAt: 200, tracked: false, flavours: ["Lemon Sriracha"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Sticker — Lemon Sriracha",       unit: "pcs", stock: 1450, reorderAt: 250, tracked: false, flavours: ["Lemon Sriracha"] },

      // Peanut Butter — flavour-specific materials
      { id: uid("RM"), line_id: makhanaLine.id, name: "Raw Makhana — Peanut Butter",    unit: "kg",  stock: 120, reorderAt: 40,  tracked: true,  flavours: ["Peanut Butter"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty box — Peanut Butter",      unit: "pcs", stock: 160, reorderAt: 120, tracked: false, flavours: ["Peanut Butter"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty packet — Peanut Butter",   unit: "pcs", stock: 1025, reorderAt: 200, tracked: false, flavours: ["Peanut Butter"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Sticker — Peanut Butter",        unit: "pcs", stock: 1450, reorderAt: 250, tracked: false, flavours: ["Peanut Butter"] },

      // Truffle & Parmesan — flavour-specific materials
      { id: uid("RM"), line_id: makhanaLine.id, name: "Raw Makhana — Truffle & Parmesan",   unit: "kg",  stock: 120, reorderAt: 40,  tracked: true,  flavours: ["Truffle & Parmesan"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty box — Truffle & Parmesan",     unit: "pcs", stock: 160, reorderAt: 120, tracked: false, flavours: ["Truffle & Parmesan"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Empty packet — Truffle & Parmesan",  unit: "pcs", stock: 1025, reorderAt: 200, tracked: false, flavours: ["Truffle & Parmesan"] },
      { id: uid("RM"), line_id: makhanaLine.id, name: "Sticker — Truffle & Parmesan",       unit: "pcs", stock: 1450, reorderAt: 250, tracked: false, flavours: ["Truffle & Parmesan"] },
    ];


  /* Recipes use the new per-flavour materials. foil is index 0 (shared). */
  const [foil, kbbqMak, kbbqBox, kbbqPkt, kbbqStk,
               lsMak,   lsBox,   lsPkt,   lsStk,
               pbMak,   pbBox,   pbPkt,   pbStk,
               tpMak,   tpBox,   tpPkt,   tpStk] = rawMaterials;

  /* Helper — build recipes for a specific flavour's materials */
  function makeRecipes(mak, box, pkt, stk) {
    return [
      {
        id: uid("RCP"), line_id: makhanaLine.id, size: "22g",
        items: [
          { material_id: mak.id,  qtyPerUnit: 0.022, stage: "Filled" },
          { material_id: pkt.id,  qtyPerUnit: 1,     stage: "Packed" },
        ],
      },
      {
        id: uid("RCP"), line_id: makhanaLine.id, size: "25g",
        items: [
          { material_id: mak.id,  qtyPerUnit: 0.025, stage: "Filled" },
          { material_id: foil.id, qtyPerUnit: 1,     stage: "Filled" },
          { material_id: box.id,  qtyPerUnit: 1,     stage: "Packed" },
          { material_id: stk.id,  qtyPerUnit: 2,     stage: "Sealed" },
        ],
      },
      {
        id: uid("RCP"), line_id: makhanaLine.id, size: "500g bulk",
        items: [
          { material_id: mak.id,  qtyPerUnit: 0.5, stage: "Filled" },
          { material_id: pkt.id,  qtyPerUnit: 1,   stage: "Packed" },
        ],
      },
    ];
  }

  /* But recipes are keyed by line+size, not flavour. Since each flavour
     now has its own materials, we need per-flavour recipes. Add flavour
     field to recipe so recipeFor() can match by flavour too. */
  const recipes = [
    ...makeRecipes(kbbqMak, kbbqBox, kbbqPkt, kbbqStk).map((r) => ({ ...r, flavour: "Korean BBQ" })),
    ...makeRecipes(lsMak,   lsBox,   lsPkt,   lsStk  ).map((r) => ({ ...r, flavour: "Lemon Sriracha" })),
    ...makeRecipes(pbMak,   pbBox,   pbPkt,   pbStk  ).map((r) => ({ ...r, flavour: "Peanut Butter" })),
    ...makeRecipes(tpMak,   tpBox,   tpPkt,   tpStk  ).map((r) => ({ ...r, flavour: "Truffle & Parmesan" })),
  ];

  const materialLots = [
    { id: uid("LOT"), material_id: kbbqMak.id, code: "RMK-000", qty: 120, remaining: 120, supplier: "Opening balance", receivedAt: now(), bin: "" },
    { id: uid("LOT"), material_id: lsMak.id,   code: "RML-000", qty: 120, remaining: 120, supplier: "Opening balance", receivedAt: now(), bin: "" },
    { id: uid("LOT"), material_id: pbMak.id,   code: "RMP-000", qty: 120, remaining: 120, supplier: "Opening balance", receivedAt: now(), bin: "" },
    { id: uid("LOT"), material_id: tpMak.id,   code: "RMT-000", qty: 120, remaining: 120, supplier: "Opening balance", receivedAt: now(), bin: "" },
  ];

  /* Destinations are now grouped by category, and each destination can
     hold multiple physical locations (e.g. "Google" → Bangalore Office,
     Mumbai Office). Reserving a carton picks category → destination →
     location, so dispatch records are precise down to the exact address. */
  const destinations = [];

  /* Warehouses are a first-class registry now, separate from destinations —
     this is where finished cartons physically sit before dispatch. Each
     warehouse carries full operational detail: address, pincode, manager,
     headcount — so "who manages this location" is always on record. */
  const warehouses = [];

  const staff = [
    { id: uid("STF"), name: "Shivansh Kumar", email: "shivansh@nutrithywellness.com", role: "Admin" },
    { id: uid("STF"), name: "Ruchit", email: "ruchit@nutrithywellness.com", role: "Warehouse Staff" },
  ];

  return {
    productLines,
    products,
    rawMaterials,
    recipes,
    materialLots,
    pendingReceipts: [],
    grnCounter: 0,
    batches: [],
    cartons: [],
    destinations,
    warehouses,
    dispatches: [],
    activity: [{ id: uid("ACT"), time: now(), user: "System", action: "Ledger initialized", detail: "TraceNut opened for the first time", tag: "system" }],
    staff,
  };
}

/* Fixed destination categories — every destination belongs to exactly
   one of these. Kept as a constant (not user-editable) so dispatch
   reporting stays clean and comparable across the whole ledger. */
/* ============================================================
   ICONS — simple generic outline glyphs, drawn from scratch
   (not lifted from any product's icon set).
   ============================================================ */
function Icon({ name, size = 18, color = "currentColor" }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" };
  switch (name) {
    case "home":
      return <svg {...common}><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9a1 1 0 0 0 1 1H10v-6h4v6h3.5a1 1 0 0 0 1-1v-9" /></svg>;
    case "box":
      return <svg {...common}><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" /><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" /></svg>;
    case "layers":
      return <svg {...common}><path d="M12 3 3 8l9 5 9-5z" /><path d="m3 12 9 5 9-5" /><path d="m3 16 9 5 9-5" /></svg>;
    case "truck":
      return <svg {...common}><rect x="2.5" y="7" width="12" height="9" rx="1" /><path d="M14.5 10.5H18l3 3V16h-6.5z" /><circle cx="7" cy="18" r="1.6" /><circle cx="17.5" cy="18" r="1.6" /></svg>;
    case "clipboard":
      return <svg {...common}><rect x="5" y="4" width="14" height="17" rx="1.5" /><rect x="9" y="2.5" width="6" height="3" rx="1" /><path d="m8.5 12 2.2 2.2L16 9.5" /></svg>;
    case "gear":
      return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></svg>;
    case "plus":
      return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
    case "chevronDown":
      return <svg {...common}><path d="m6 9 6 6 6-6" /></svg>;
    case "x":
      return <svg {...common}><path d="M6 6l12 12M18 6 6 18" /></svg>;
    case "search":
      return <svg {...common}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>;
    default:
      return null;
  }
}

/* ============================================================
   ATOMS
   ============================================================ */
function Card({ children, style, className = "" }) {
  return <div className={`premium-card ${className}`.trim()} style={{ minWidth: 0, maxWidth: "100%", boxSizing: "border-box", background: "#fff", border: `1px solid ${LINE}`, borderRadius: 16, padding: 22, ...style }}>{children}</div>;
}
function Button({ children, kind = "ghost", onClick, disabled, style, className = "" }) {
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const kinds = {
    primary: { background: hover && !disabled ? BLUE_DARK : BLUE, color: "#fff", border: "none" },
    ghost: { background: hover && !disabled ? PAPER : "#fff", color: INK, border: `1px solid ${LINE}` },
    danger: { background: hover && !disabled ? "#FAE6E3" : "#fff", color: RED, border: `1px solid ${RED}` },
  };
  return (
    <button
      className={`premium-button premium-button--${kind} ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        padding: "9px 16px",
        borderRadius: 10,
        fontSize: 13,
        fontWeight: 600,
        fontFamily: SANS,
        cursor: disabled ? "not-allowed" : "pointer",
        // Disabled uses a genuinely muted, low-contrast look; enabled
        // (including primary) is always shown at full strength — opacity
        // is no longer used to fake "disabled", which was previously
        // making a merely-not-yet-valid primary button look broken.
        ...(disabled
          ? { background: "#EEF1F5", color: "#A6B0C0", border: `1px solid ${LINE}` }
          : kinds[kind]),
        boxShadow: focused && !disabled ? `0 0 0 3px ${BLUE}33` : "none",
        transition: "background 0.12s ease, box-shadow 0.12s ease",
        ...style,
      }}
    >
      {children}
    </button>
  );
}
function Pill({ text, tone = "default" }) {
  const tones = {
    default: { bg: "#EEF1F5", fg: SLATE },
    good: { bg: "#E4F3EA", fg: GREEN },
    warn: { bg: "#FCF0DE", fg: AMBER },
    bad: { bg: "#FAE6E3", fg: RED },
    blue: { bg: "#E7EDFC", fg: BLUE_DARK },
  };
  const t = tones[tone];
  return (
    <span className="premium-pill" style={{ background: t.bg, color: t.fg, fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 999, whiteSpace: "nowrap", fontFamily: SANS }}>
      {text}
    </span>
  );
}
function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 13 }}>
      <div style={{ fontSize: 11.5, color: SLATE, marginBottom: 5, fontFamily: SANS, fontWeight: 500 }}>{label}</div>
      {children}
    </div>
  );
}
const inputStyle = { width: "100%", padding: "9px 11px", borderRadius: 6, border: `1px solid ${LINE}`, fontSize: 13, boxSizing: "border-box", fontFamily: SANS, background: "#fff" };

function Table({ cols, rows }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: SANS }}>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c} style={{ textAlign: "left", padding: "10px 10px", color: SLATE, fontSize: 11, fontWeight: 600, borderBottom: `1px solid ${LINE}`, background: "#FAFBFC" }}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} style={{ padding: "11px 10px", borderBottom: `1px solid ${LINE}` }}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* Simple centered modal overlay — used for "Add material" etc.
   Closes on Escape and moves focus into the dialog on open, so keyboard
   and screen-reader users aren't left focused on content behind it. */
function Modal({ title, onClose, children, width = 560 }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    dialogRef.current?.focus();
    return () => document.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="premium-modal-backdrop" style={{ position: "fixed", inset: 0, background: "rgba(23,19,26,0.52)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }} onClick={onClose}>
      <div
        className="premium-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ width, maxWidth: "92vw", maxHeight: "88vh", overflow: "auto", background: "#fff", borderRadius: 10, padding: 26, boxShadow: "0 20px 60px rgba(14,27,46,0.35)", outline: "none" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div style={{ fontSize: 17, fontWeight: 700 }}>{title}</div>
          <button onClick={onClose} aria-label="Close dialog" style={{ border: "none", background: "none", cursor: "pointer", color: SLATE, padding: 4 }}>
            <Icon name="x" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ============================================================
   BARCODE SCANNER MODAL — opens the device camera and decodes
   EAN-13 barcodes in real time via ZXing, calling onDetected(code)
   the instant a valid one is read. Shared by "Pack a carton"
   (scan-to-pack) and "Scan carton" (dispatch) so both use one real
   camera flow. Always offers a manual-entry fallback beneath the
   viewfinder — camera access can fail (permission denied, no
   camera, desktop testing, etc.) and the warehouse floor shouldn't
   stall because of that.
   ============================================================ */
function BarcodeScannerModal({ title, hint, onDetected, onClose }) {
  const videoRef = useRef(null);
  const readerRef = useRef(null);
  const detectedRef = useRef(false); // true once a code has been read, so cleanup never resets twice
  const [status, setStatus] = useState("starting"); // "starting" | "scanning" | "error"
  const [errorMsg, setErrorMsg] = useState("");
  const [manualValue, setManualValue] = useState("");
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatus("error");
        setErrorMsg("This browser doesn't support camera access. Use manual entry below.");
        setShowManual(true);
        return;
      }
      try {
        // Restrict decoding to EAN-13 only — this is the format actually
        // printed on the boxes, and narrowing the format list makes the
        // decoder both faster and less likely to misread noise as a code.
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128]);
        const reader = new BrowserMultiFormatReader(hints);
        readerRef.current = reader;

        const devices = await BrowserMultiFormatReader.listVideoInputDevices();
        if (cancelled) return;
        // Prefer a rear/environment-facing camera when the device exposes a label for it
        const rearDevice = devices.find((d) => /back|rear|environment/i.test(d.label));
        const deviceId = rearDevice?.deviceId || devices[0]?.deviceId;

        setStatus("scanning");
        await reader.decodeFromVideoDevice(deviceId, videoRef.current, (result) => {
          if (cancelled || detectedRef.current) return;
          if (result && result.getText()) {
            const text = result.getText().trim();
            // Mark as detected BEFORE resetting/calling back — this is the
            // one flag both this callback and the unmount cleanup below
            // check, so the reader is only ever reset once. Calling
            // reset() a second time (once here, once again when the modal
            // unmounts a moment later after onDetected closes it) was
            // throwing inside ZXing's internal cleanup and crashing the
            // whole app to a blank white screen with no way to recover.
            detectedRef.current = true;
            try { reader.reset(); } catch { /* already tearing down, ignore */ }
            onDetected(text);
          }
          // NotFoundException fires continuously while no code is in frame —
          // that's expected/normal, not an error to surface to the user.
        });
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setErrorMsg(
          err && err.name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access and try again, or enter the code manually below."
            : "Couldn't access the camera on this device. Enter the code manually below."
        );
        setShowManual(true);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (readerRef.current && !detectedRef.current) {
        try { readerRef.current.reset(); } catch { /* ignore teardown errors */ }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(14,27,46,0.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 380, maxWidth: "92vw", background: "#fff", borderRadius: 14, overflow: "hidden", boxShadow: "0 20px 60px rgba(14,27,46,0.45)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 16px", borderBottom: `1px solid ${LINE}` }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
            {hint && <div style={{ fontSize: 11, color: SLATE, marginTop: 1 }}>{hint}</div>}
          </div>
          <button onClick={onClose} style={{ border: "none", background: "none", cursor: "pointer", color: SLATE, padding: 4 }}>
            <Icon name="x" size={18} />
          </button>
        </div>

        <div style={{ position: "relative", background: "#000", aspectRatio: "16 / 10" }}>
          <video ref={videoRef} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover", display: status === "scanning" ? "block" : "none" }} />

          {status === "scanning" && (
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
              <div style={{ width: "78%", height: "38%", border: `3px solid ${BLUE}`, borderRadius: 8, boxShadow: "0 0 0 2000px rgba(0,0,0,0.35)" }} />
            </div>
          )}

          {status === "starting" && (
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 13 }}>
              Starting camera…
            </div>
          )}

          {status === "error" && (
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
              <div style={{ color: "#fff", fontSize: 12.5, textAlign: "center", lineHeight: 1.5 }}>⚠ {errorMsg}</div>
            </div>
          )}
        </div>

        <div style={{ padding: "14px 16px" }}>
          {status === "scanning" && (
            <div style={{ fontSize: 11.5, color: SLATE, textAlign: "center", marginBottom: 10 }}>
              Hold the box's barcode level inside the frame, a few inches back — it'll scan automatically.
            </div>
          )}

          {!showManual ? (
            <button
              onClick={() => setShowManual(true)}
              style={{ border: "none", background: "none", color: BLUE, fontSize: 12, fontWeight: 600, cursor: "pointer", width: "100%", textAlign: "center", padding: "6px 0", fontFamily: SANS }}
            >
              Can't scan? Enter the barcode number manually
            </button>
          ) : (
            <div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  value={manualValue}
                  onChange={(e) => setManualValue(e.target.value.replace(/\D/g, "").slice(0, 13))}
                  placeholder="13-digit barcode number…"
                  inputMode="numeric"
                  style={{ ...inputStyle, flex: 1, fontFamily: "monospace" }}
                  autoFocus
                />
                <Button kind="primary" disabled={manualValue.length !== 13} onClick={() => onDetected(manualValue)}>
                  Use
                </Button>
              </div>
              {manualValue.length === 13 && !isValidEan13(manualValue) && (
                <div style={{ fontSize: 11, color: AMBER, marginTop: 6 }}>
                  That doesn't look like a valid EAN-13 (check digit doesn't match) — double-check the number.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   BARCODE LABEL — renders an actual scannable EAN-13 barcode (not
   just text) for a given 13-digit code. This is what gets printed
   and stuck on a physical batch or carton — without it,
   BarcodeScannerModal above has nothing real to scan. Shared by
   the batch label (Production) and the carton label (Orders).
   ============================================================ */
function BarcodeLabel({ value, height = 60 }) {
  const svgRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: /^\d{13}$/.test(value) ? "EAN13" : "CODE128",
        height,
        width: 1.6,
        fontSize: 13,
        margin: 6,
        background: "#FFFFFF",
        lineColor: INK,
      });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [value, height]);

  if (!value || failed) {
    return (
      <div style={{ padding: "10px 14px", background: PAPER, border: `1px dashed ${LINE}`, fontSize: 10.5, color: SLATE, textAlign: "center" }}>
        Couldn't render barcode
      </div>
    );
  }
  return <svg ref={svgRef} />;
}

/* ============================================================
   ADD PRODUCT / ADD MATERIAL MODALS — shared by the global
   Create menu and the Inventory tab, so "Create" always opens
   a real form instead of just navigating somewhere.
   ============================================================ */
function AddProductModal({ productLines, products, onClose, onAdd }) {
  const [lineId, setLineId] = useState(productLines[0]?.id || "__new__");
  const [newLineName, setNewLineName] = useState("");
  const [flavour, setFlavour] = useState("");
  const [size, setSize] = useState("");
  const [code, setCode] = useState("");

  const isNewLine = lineId === "__new__";
  const lineProducts = isNewLine ? [] : products.filter((p) => p.line_id === lineId);
  const flavours = [...new Set(lineProducts.map((p) => p.flavour))].sort();
  const existing = lineProducts.find((p) => p.flavour.toLowerCase() === flavour.trim().toLowerCase());
  const duplicate = lineProducts.find(
    (p) => p.flavour.toLowerCase() === flavour.trim().toLowerCase() && p.size.toLowerCase() === size.trim().toLowerCase()
  );
  const newLineNameTaken = isNewLine && productLines.some((l) => l.name.toLowerCase() === newLineName.trim().toLowerCase());

  return (
    <Modal title="New product" onClose={onClose}>
      <Field label="Product line">
        <select value={lineId} onChange={(e) => { setLineId(e.target.value); setFlavour(""); setSize(""); setCode(""); }} style={inputStyle}>
          {productLines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          <option value="__new__">+ Create new product line…</option>
        </select>
      </Field>
      {isNewLine && (
        <Field label="New product line name">
          <input value={newLineName} onChange={(e) => setNewLineName(e.target.value)} placeholder="e.g. Peanuts" style={inputStyle} />
        </Field>
      )}
      {newLineNameTaken && <div style={{ fontSize: 12, color: RED, marginBottom: 12 }}>A product line with that name already exists — select it above instead.</div>}
      <Field label="Flavour">
        <input
          value={flavour}
          onChange={(e) => setFlavour(e.target.value)}
          placeholder={isNewLine ? "e.g. Classic Salted" : "New flavour — or an existing one to add a new size"}
          list="tracenut-flavours"
          style={inputStyle}
        />
        <datalist id="tracenut-flavours">
          {flavours.map((f) => <option key={f} value={f} />)}
        </datalist>
      </Field>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <Field label="Pack size">
          <input value={size} onChange={(e) => setSize(e.target.value)} placeholder="e.g. 40g" style={inputStyle} />
        </Field>
        <Field label="3-digit lot code">
          {existing ? (
            <div style={{ ...inputStyle, background: PAPER, color: SLATE }}>{existing.code} — reused from {existing.flavour}</div>
          ) : (
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="e.g. 201" style={inputStyle} />
          )}
        </Field>
      </div>
      <div style={{ fontSize: 11, color: SLATE, marginBottom: 16 }}>
        Every product belongs to one product line ({productLines.map((l) => l.name).join(", ")}{isNewLine && newLineName.trim() ? `, ${newLineName.trim()}` : ""}) — its flavours, sizes, and raw materials stay separate from every other line. The 3-digit code prefixes every batch lot number for this flavour (e.g. 201-001).
      </div>
      {duplicate && <div style={{ fontSize: 12, color: RED, marginBottom: 12 }}>That flavour + size already exists in this product line.</div>}
      <div style={{ display: "flex", gap: 10 }}>
        <Button
          kind="primary"
          disabled={
            !flavour.trim() ||
            !size.trim() ||
            !!duplicate ||
            (isNewLine && (!newLineName.trim() || newLineNameTaken)) ||
            (!existing && code.length !== 3)
          }
          onClick={() => onAdd(lineId, newLineName, flavour.trim(), size.trim(), code)}
        >
          Add product
        </Button>
        <Button kind="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </Modal>
  );
}

/* ============================================================
   SESSION PICKER
   ============================================================ */
function SessionPicker({ staff, onSelect }) {
  return (
    <div className="premium-login" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: NAVY, fontFamily: SANS, padding: "24px 20px", boxSizing: "border-box" }}>
      <style>{FONT_IMPORT}</style>
      <div className="premium-login-card" style={{ width: 480, maxWidth: "100%" }}>
        <div className="session-brand">
          <div className="session-brand-mark"><Icon name="layers" size={20} /></div>
          <div><div className="session-brand-name">TraceNut</div><div className="session-brand-subtitle">Operations Management</div></div>
        </div>
        <div className="session-heading"><h1>Welcome back</h1><p>Select your account to continue</p></div>
        <div className="session-user-list">
        {staff.map((u) => (
          <button
            className="session-user-card"
            key={u.id}
            onClick={() => onSelect(u)}
          >
            <span className="session-user-avatar" aria-hidden="true">
              {u.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}
            </span>
            <span className="session-user-details">
              <b>{u.name}</b>
              <span>{u.role}</span>
              <small>{u.email}</small>
            </span>
            <span className="session-user-arrow" aria-hidden="true">→</span>
          </button>
        ))}
        </div>
        <div className="session-helper">
          Choose your account to access TraceNut
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   FLOW LEDGER
   ============================================================ */
function FlowLedger({ store, setTab }) {
  const isMobile = useIsMobile();
  const lowCount = store.rawMaterials.filter((m) => m.stock < m.reorderAt).length;
  const totalMaterials = store.rawMaterials.length;
  const anyLow = lowCount > 0;
  const inProduction = store.batches.filter((b) => b.stage !== "Sealed").reduce((a, b) => a + b.remaining, 0);
  const packed = store.cartons.filter((c) => c.status === "Sealed" || c.status === "Packed" || c.status === "Reserved").length;
  const dispatched = store.cartons.filter((c) => c.status === "Dispatched").length;

  const stages = [
    { key: "inventory", label: "Raw Materials", value: anyLow ? lowCount : "✓", sub: anyLow ? `of ${totalMaterials} materials need reorder` : `all ${totalMaterials} materials stocked`, tone: anyLow ? "#f2c17e" : "#7bd6a5" },
    { key: "production", label: "In Production", value: inProduction, sub: `${store.batches.filter((b) => b.stage !== "Sealed").length} batches active`, tone: "#8fb4ff" },
    { key: "dispatch", label: "Packed & Ready", value: packed, sub: "cartons sealed", tone: "#d8dfec" },
    { key: "dispatch", label: "Dispatched", value: dispatched, sub: "cartons out", tone: "#7bd6a5" },
  ];

  return (
    <div className="flow-ledger" style={{ padding: isMobile ? "18px 16px" : "24px 26px", marginBottom: 22 }}>
      <div style={{ fontSize: 12.5, color: BLUE, letterSpacing: 1.2, textTransform: "uppercase", marginBottom: 4, fontWeight: 700 }}>The Flow Ledger</div>
      <div style={{ fontSize: 12, color: "#8b98ae", marginBottom: isMobile ? 16 : 22 }}>Every packet's journey, in one line — from raw material to the door it left through.</div>
      {isMobile ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          {stages.map((s) => (
            <div className="flow-step" key={s.label + s.value} onClick={() => setTab(s.key)} style={{ cursor: "pointer" }}>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#fff", lineHeight: 1 }}>{s.value}</div>
              <div style={{ fontSize: 11.5, color: "#d8dfec", fontWeight: 600, marginTop: 5 }}>{s.label}</div>
              <div style={{ fontSize: 10, color: s.tone, marginTop: 2 }}>{s.sub}</div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0 }}>
          {stages.map((s, i) => (
            <React.Fragment key={s.label}>
              <div className="flow-step" onClick={() => setTab(s.key)} style={{ cursor: "pointer", minWidth: 150, padding: "10px 18px" }}>
                <div style={{ fontSize: 32, fontWeight: 800, color: "#fff", lineHeight: 1 }}>{s.value}</div>
                <div style={{ fontSize: 12.5, color: "#d8dfec", fontWeight: 600, marginTop: 6 }}>{s.label}</div>
                <div style={{ fontSize: 11, color: s.tone, marginTop: 2 }}>{s.sub}</div>
              </div>
              {i < stages.length - 1 && <div style={{ color: NAVY_LINE, fontSize: 18, padding: "0 6px", flexShrink: 0 }}>→</div>}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   ERROR BOUNDARY — catches any uncaught render/effect error
   (e.g. a third-party library like the camera scanner throwing
   during its own teardown) and shows a recoverable screen instead
   of the whole app going blank white with no way back in.
   ============================================================ */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || "Something went wrong." };
  }
  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error("TraceNut crashed:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: PAPER, fontFamily: SANS, padding: 24 }}>
          <div style={{ maxWidth: 420, textAlign: "center" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>⚠️</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Something went wrong</div>
            <div style={{ fontSize: 13, color: SLATE, marginBottom: 20, lineHeight: 1.6 }}>
              {this.state.message}
              <br />
              This is usually temporary — often caused by the camera closing unexpectedly. Reloading fixes it, and nothing you've done so far is lost until you refresh (this is a prototype with no backend, so a reload does reset the session).
            </div>
            <Button kind="primary" onClick={() => window.location.reload()}>Reload TraceNut</Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/* ============================================================
   MAIN APP
   ============================================================ */
function TraceNutApp() {
  const [store, setStore] = useState(() => {
    const initial = seed();
    const normalized=normalizeInventoryState({ ...initial, destinations: normalizeDestinations(initial.destinations) });
    return {...normalized,finishedGoodsRecords:normalizeFinishedGoods(normalized)};
  });
  const [tab, setTab] = useState("dashboard");
  const [session, setSession] = useState(null);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showAddMaterial, setShowAddMaterial] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState(null);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const storeRef = useRef(store);
  const batchCreationLockRef = useRef(false);
  const stageActionLocksRef = useRef(new Set());
  const inspectionLocksRef = useRef(new Set());
  storeRef.current = store;
  // Called unconditionally, before the early return below — hooks must run
  // in the same order on every render regardless of session state.
  const isMobile = useIsMobile();

  // This is a frontend prototype with no backend — nothing survives a
  // refresh. Warn before it happens rather than let someone lose work
  // and think the tool is broken.
  useEffect(() => {
    function handleBeforeUnload(e) {
      if (store.batches.length > 0 || store.cartons.length > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [store.batches.length, store.cartons.length]);

  function patch(fn) {
    setStore((s) => {
      const copy = JSON.parse(JSON.stringify(s));
      fn(copy);
      return copy;
    });
  }
  function logEntry(action, detail, tag) {
    return { id: uid("ACT"), time: now(), user: session?.name || "Unknown", action, detail, tag };
  }

  /* Core shared helper — deducts recipe materials that belong to `stage`
     from inventory. Called by createBatch (stage="Filled") and advanceBatch
     (stage = the new stage being entered). Returns an array of log lines. */
  function deductMaterialsForStage(s, product, recipe, qty, stage, batchCode) {
    const stageItems = (recipe?.items || []).filter((it) => it.stage === stage);
    if (stageItems.length === 0) return [];
    const usageLines = [];
    stageItems.forEach((req) => {
      const material = s.rawMaterials.find((m) => m.id === req.material_id);
      if (!material) return;
      const needed = req.qtyPerUnit * qty;
      if (material.tracked) {
        let remainingNeed = needed;
        const usedFrom = [];
        const lots = s.materialLots
          .filter((l) => l.material_id === material.id && l.remaining > 0 && (!l.expiryDate || l.expiryDate >= new Date().toISOString().slice(0, 10)))
          .sort((a, b) => a.expiryDate && b.expiryDate ? a.expiryDate.localeCompare(b.expiryDate) : (a.receivedAt < b.receivedAt ? -1 : 1)); // FEFO when expiry exists, otherwise FIFO
        for (const lot of lots) {
          if (remainingNeed <= 0) break;
          const take = Math.min(lot.remaining, remainingNeed);
          lot.remaining = Math.round((lot.remaining - take) * 1000) / 1000;
          remainingNeed = Math.round((remainingNeed - take) * 1000) / 1000;
          usedFrom.push(`${fmtQty(material.unit, take)} ${material.unit} from lot ${lot.code}`);
        }
        consumeStock(s, { itemId: material.id, quantity: needed, unitOfMeasure: material.unit, relatedProductionBatchId: batchCode, reason: `Consumed at ${stage} stage` }, session);
        usageLines.push(`${material.name}: ${usedFrom.join(" + ") || "insufficient tracked stock"}`);
      } else {
        consumeStock(s, { itemId: material.id, quantity: needed, unitOfMeasure: material.unit, relatedProductionBatchId: batchCode, reason: `Consumed at ${stage} stage` }, session);
        usageLines.push(`${fmtQty(material.unit, needed)} ${material.unit} ${material.name}`);
      }
    });
    return usageLines;
  }

  function createBatch(productId, qty, deadline) {
    if (batchCreationLockRef.current) return { error: "This batch submission is already being processed." };
    batchCreationLockRef.current = true;
    const currentStore = storeRef.current;
    const product = currentStore.products.find((p) => p.id === productId);
    const recipe = recipeFor(currentStore.recipes, product);
    if (!product || !recipe || !(Number(qty) > 0)) {
      batchCreationLockRef.current = false;
      return { error: "Unable to create this batch. Check the product, recipe, and quantity." };
    }
    patch((s) => {
      const seqNum = s.batches.filter((b) => b.product_id === productId).length + 1;
      const batch = {
        id: uid("BAT"),
        product_id: productId,
        code: `${product.code}-${String(seqNum).padStart(3, "0")}`,
        ean13: makeEan13({ productCode: product.code, serial: seqNum, typeFlag: "0" }),
        qty,
        remaining: qty,
        stage: "Filled",
        createdAt: now(),
        deadline: deadline || null,
        actualQty: null,
        inspected: false,
        reworkQty: 0,
      };
      s.batches.unshift(batch);

      // Deduct stage "Filled" materials immediately — this is what's consumed
      // by the physical filling operation that happens when a batch is created.
      const usageLines = deductMaterialsForStage(s, product, recipe, qty, "Filled", batch.code);

      s.activity.unshift(logEntry(
        "Batch created",
        `${qty} × ${product.flavour} · ${product.size} — lot ${batch.code}${deadline ? `, due ${deadline}` : ""}`,
        "production"
      ));
      if (usageLines.length) {
        s.activity.unshift(logEntry(
          "Raw materials consumed — Filled stage",
          `Lot ${batch.code}: ${usageLines.join("; ")}`,
          "inventory"
        ));
      }
    });
    window.setTimeout(() => { batchCreationLockRef.current = false; }, 300);
    return { success: true };
  }

  /* Registers stock that already physically exists — made before TraceNut
     was in use, or otherwise produced outside the normal pipeline. Unlike
     createBatch, this does NOT touch raw material stock (nothing was
     consumed through this app, so nothing should be deducted) and skips
     straight to Sealed + inspected, since it's already finished goods
     sitting in the warehouse, not something mid-production. Every such
     batch is flagged `backfilled: true` and logged distinctly, so the
     accountability trail never confuses "we made this" with "we're just
     recording that this already existed."
     `originalEan13` is optional — the barcode that was already physically
     printed on these boxes before TraceNut, captured by scanning it during
     registration. It's kept alongside the new TraceNut-generated `ean13`
     (not replacing it) so old, unrelabeled boxes stay scannable under
     their existing barcode instead of requiring every one to be
     physically re-labeled before it works with this system. */
  function registerExistingStock(productId, qty, note, originalEan13, warehouseId) {
    const product = store.products.find((p) => p.id === productId);
    if(!store.warehouses.some(w=>w.id===warehouseId&&w.status==="ACTIVE"))return {error:"Select an active finished-goods warehouse."};
    patch((s) => {
      const seqNum = s.batches.filter((b) => b.product_id === productId).length + 1;
      const batch = {
        id: uid("BAT"),
        product_id: productId,
        code: `${product.code}-${String(seqNum).padStart(3, "0")}`,
        ean13: makeEan13({ productCode: product.code, serial: seqNum, typeFlag: "0" }),
        originalEan13: originalEan13 || null,
        qty,
        remaining: qty,
        stage: "Sealed",
        createdAt: now(),
        deadline: null,
        actualQty: qty,
        inspected: true,
        reworkQty: 0,
        backfilled: true,
        warehouse_id: warehouseId,
      };
      s.batches.unshift(batch);
      addFinishedGoods(s,{productLineId:product.productLineId,productId:product.productId,skuId:productId,productionBatchId:batch.id,warehouseId,sourceType:"Existing Stock",sourceReferenceId:batch.id,manufacturedAt:batch.createdAt,qualityApprovedAt:batch.createdAt},"Available for Packing",qty,"FINISHED_GOODS_AVAILABLE",session);
      s.activity.unshift(logEntry(
        "Existing stock registered",
        `${qty} × ${product.flavour} · ${product.size} — lot ${batch.code}, entered as pre-existing stock (no raw materials deducted)${originalEan13 ? `, original barcode ${originalEan13} still recognized` : ""}${note ? ` — ${note}` : ""}`,
        "production"
      ));
    });
  }

  function advanceBatch(batchId, expectedStage) {
    const stageOrder = ["Filled", "Packed", "Sealed"];
    if (stageActionLocksRef.current.has(batchId)) return { error: "This stage action is already being processed." };
    const currentStore = storeRef.current;
    const batch = currentStore.batches.find((b) => b.id === batchId);
    if (!batch) return { error: "Batch was not found." };
    if (expectedStage && batch.stage !== expectedStage) return { error: `This action was already completed. Batch is currently ${batch.stage}.` };
    const product = currentStore.products.find((p) => p.id === batch.product_id);
    const recipe = recipeFor(currentStore.recipes, product);
    const currentIdx = stageOrder.indexOf(batch.stage);
    const nextStage = stageOrder[Math.min(currentIdx + 1, stageOrder.length - 1)];
    if (nextStage === batch.stage) return { error: "This stage action was already completed." };
    stageActionLocksRef.current.add(batchId);

    patch((s) => {
      const b = s.batches.find((x) => x.id === batchId);
      if (!b || b.stage !== batch.stage) return;
      b.stage = nextStage;

      // Deduct materials that belong to the stage we just entered.
      // e.g. advancing to "Packed" deducts boxes/secondary packaging;
      // advancing to "Sealed" deducts stickers/tape.
      const usageLines = deductMaterialsForStage(s, product, recipe, b.qty, nextStage, b.code);

      s.activity.unshift(logEntry(
        "Batch stage advanced",
        `${product.flavour} · ${product.size} — lot ${b.code} → ${nextStage}`,
        "production"
      ));
      if (usageLines.length) {
        s.activity.unshift(logEntry(
          `Raw materials consumed — ${nextStage} stage`,
          `Lot ${b.code}: ${usageLines.join("; ")}`,
          "inventory"
        ));
      }
    });
    window.setTimeout(() => { stageActionLocksRef.current.delete(batchId); }, 300);
    return { success: true };
  }

  function confirmActualQty(batchId, actualQty) {
    const batch = store.batches.find((b) => b.id === batchId);
    const product = store.products.find((p) => p.id === batch.product_id);
    patch((s) => {
      s.batches = s.batches.map((b) => (b.id === batchId ? { ...b, actualQty } : b));
      const diff = actualQty - batch.qty;
      const diffNote = diff === 0 ? "matches plan" : diff > 0 ? `${diff} more than planned` : `${Math.abs(diff)} short of plan`;
      s.activity.unshift(logEntry("Actual quantity recorded", `${product.flavour} · ${product.size} — lot ${batch.code}: planned ${batch.qty}, actual ${actualQty} (${diffNote})`, "production"));
    });
  }

  /* Stage 3 of the warehouse flow: a sealed batch must pass finished-goods
     inspection before it can be packed. Rejected units are recorded as a
     loss with reasons; rework units go into a rework bucket and come back
     through re-inspection before they can be packed.
     lossItems = [{ qty, reason }], reworkItems = [{ qty, reason }] */
  function completeInspection(batchId, lossItems, reworkItems, warehouseId) {
    if (inspectionLocksRef.current.has(batchId)) return { error: "This inspection is already being processed." };
    const currentStore = storeRef.current;
    const batch = currentStore.batches.find((b) => b.id === batchId);
    if (!batch) return { error: "Batch was not found." };
    if (batch.stage !== "Sealed") return { error: "Inspection is available only after the batch is Sealed." };
    if (batch.inspected) return { error: "Inspection was already completed for this batch." };
    const product = currentStore.products.find((p) => p.id === batch.product_id);
    const loss = lossItems.reduce((a, it) => a + (Number(it.qty) || 0), 0);
    const rework = reworkItems.reduce((a, it) => a + (Number(it.qty) || 0), 0);
    const good = batch.remaining - Math.min(loss + rework, batch.remaining);
    if(!currentStore.warehouses.some(w=>w.id===warehouseId&&w.status==="ACTIVE"))return {error:"Select an active finished-goods warehouse."};
    inspectionLocksRef.current.add(batchId);
    patch((s) => {
      const currentBatch = s.batches.find((b) => b.id === batchId);
      if (!currentBatch || currentBatch.stage !== "Sealed" || currentBatch.inspected) return;
      s.batches = s.batches.map((b) =>
        b.id === batchId ? { ...b, inspected: true, inspectedAt:now(), warehouse_id:warehouseId, remaining: good, lossQty:loss, reworkQty: (b.reworkQty || 0) + Math.min(rework, batch.remaining - loss) } : b
      );
      if(good>0)addFinishedGoods(s,{productLineId:product.productLineId,productId:product.productId,skuId:product.id,productionBatchId:batchId,warehouseId,sourceType:"Production Batch",sourceReferenceId:batchId,manufacturedAt:batch.createdAt,qualityApprovedAt:now()},"Available for Packing",good,"FINISHED_GOODS_QUALITY_APPROVED",session);
      if(loss>0)addFinishedGoods(s,{productLineId:product.productLineId,productId:product.productId,skuId:product.id,productionBatchId:batchId,warehouseId,sourceType:"Production Batch",sourceReferenceId:`${batchId}-rejected`},"Rejected",loss,"FINISHED_GOODS_REJECTED",session);
      if (loss > 0) {
        const lossDetail = lossItems.filter((it) => it.qty > 0).map((it) => `${it.qty} — ${it.reason || "no reason"}`).join("; ");
        s.activity.unshift(logEntry("Loss recorded", `${loss} × ${product.flavour} · ${product.size} from lot ${batch.code} rejected at inspection: ${lossDetail}`, "production"));
      }
      if (rework > 0) {
        const rwDetail = reworkItems.filter((it) => it.qty > 0).map((it) => `${it.qty} — ${it.reason || "no reason"}`).join("; ");
        s.activity.unshift(logEntry("Sent to rework", `${rework} × ${product.flavour} · ${product.size} from lot ${batch.code}: ${rwDetail}`, "production"));
      }
      s.activity.unshift(logEntry("Inspection completed", `Lot ${batch.code} (${product.flavour} · ${product.size}) — ${good} good cleared for packing${rework > 0 ? `, ${rework} to rework` : ""}${loss > 0 ? `, ${loss} scrapped` : ""}`, "production"));
    });
    window.setTimeout(() => { inspectionLocksRef.current.delete(batchId); }, 300);
    return { success: true };
  }

  /* Rework loop: reworked units come back through re-inspection — good
     units rejoin the packable count, the rest are scrapped as loss.
     scrapItems = [{ qty, reason }] */
  function completeRework(batchId, goodQty, scrapItems) {
    const batch = store.batches.find((b) => b.id === batchId);
    const product = store.products.find((p) => p.id === batch.product_id);
    const good = Math.min(Math.max(0, Number(goodQty) || 0), batch.reworkQty || 0);
    const scrapped = (batch.reworkQty || 0) - good;
    patch((s) => {
      s.batches = s.batches.map((b) => (b.id === batchId ? { ...b, remaining: b.remaining + good, reworkQty: 0 } : b));
      if (scrapped > 0) {
        const scrapDetail = scrapItems.filter((it) => it.qty > 0).map((it) => `${it.qty} — ${it.reason || "no reason"}`).join("; ");
        s.activity.unshift(logEntry("Loss recorded", `${scrapped} × ${product.flavour} · ${product.size} from lot ${batch.code} scrapped after rework: ${scrapDetail}`, "production"));
      }
      s.activity.unshift(logEntry("Rework completed", `Lot ${batch.code} — ${good} reworked units passed re-inspection and are packable again${scrapped > 0 ? `, ${scrapped} scrapped` : ""}`, "production"));
    });
  }

  /* Packing now stores a warehouseId (from the Warehouses registry)
     instead of free-text location — so every carton's physical home is
     a real, addressable record, not a typed string. */
  function packCarton(batchId, qty, warehouseId) {
    const batch = store.batches.find((b) => b.id === batchId);
    if (!batch || batch.stage !== "Sealed" || !batch.inspected) return;
    const n = Math.min(Math.max(1, Number(qty) || 0), batch.remaining);
    if (n <= 0) return;
    const product = store.products.find((p) => p.id === batch.product_id);
    const warehouse = store.warehouses.find((w) => w.id === warehouseId);
    patch((s) => {
      const productBatchIds = new Set(s.batches.filter((b) => b.product_id === batch.product_id).map((b) => b.id));
      const cartonSeq = s.cartons.filter((c) => productBatchIds.has(c.batch_id)).length + 1;
      const carton = {
        id: uid("CAR"),
        code: uid("BOX"),
        ean13: makeEan13({ productCode: product.code, serial: cartonSeq, typeFlag: "1" }),
        batch_id: batchId,
        qty: n,
        status: "Sealed",
        createdAt: now(),
        warehouse_id: warehouseId || null,
        packedBy: session?.name || "Unknown",
        reserved_destination_id: null,
        reserved_location_id: null,
      };
      s.cartons.unshift(carton);
      s.batches = s.batches.map((b) => (b.id === batchId ? { ...b, remaining: b.remaining - n } : b));
      s.activity.unshift(logEntry("Carton sealed", `${n} × ${product.flavour} · ${product.size} — box ${carton.code}, from lot ${batch.code} (${batch.remaining - n} left in this lot)${warehouse ? `, stored at ${warehouse.name}` : ""}`, "packing"));
    });
  }

  function sealMixedCarton(warehouseId, lines, packingNotes = "") {
    const warehouse = store.warehouses.find((w) => w.id === warehouseId && w.status === "ACTIVE");
    if (!warehouse) return { error: "Select a warehouse before packing." };
    if (!lines.length) return { error: "Carton has no products." };
    for (const line of lines) {
      const batch = store.batches.find((b) => b.id === line.productionBatchId);
      const available=store.finishedGoodsRecords.find(r=>r.productionBatchId===line.productionBatchId&&r.warehouseId===warehouseId&&r.status==="Available for Packing")?.quantity||0;
      if (!batch || batch.stage !== "Sealed" || !batch.inspected || available < line.quantity) return { error: "Insufficient finished-goods quantity in the selected warehouse." };
    }
    const code = cartonCode(store.cartons);
    if (store.cartons.some((c) => c.code === code)) return { error: "Carton code already exists." };
    const ts = now();
    patch((s) => {
      const carton = {
        id: uid("CAR"), code, status: "Packed", warehouse_id: warehouseId, warehouseNameSnapshot: warehouse.name,
        lines: lines.map((l) => ({ ...l })), totalUnits: lines.reduce((n, l) => n + l.quantity, 0),
        totalSkuCount: new Set(lines.map((l) => l.productId)).size, createdAt: ts, packedAt: ts,
        createdBy: session?.name || "Unknown", packedBy: session?.name || "Unknown",
        reserved_destination_id: null, reserved_location_id: null, packingNotes,
      };
      carton.activityHistory = [
        cartonActivity(carton.id, "CARTON_SEALED", `Carton ${code} sealed by ${session?.name || "Unknown"}`, session, { totalUnits: carton.totalUnits }),
        ...lines.map((l) => cartonActivity(carton.id, "PRODUCT_ADDED", `${l.quantity} units of ${l.flavourSnapshot} ${l.sizeSnapshot} added`, session, { productId: l.productId, batchId: l.productionBatchId, quantity: l.quantity })),
        cartonActivity(carton.id, "WAREHOUSE_ASSIGNED", `Warehouse assigned: ${warehouse.name}`, session, { warehouseId }),
        cartonActivity(carton.id, "CARTON_CREATED", `Carton ${code} created by ${session?.name || "Unknown"}`, session),
      ];
      s.cartons.unshift(carton);
      transitionFinishedGoods(s,lines.map(l=>({skuId:l.skuId||l.productId,productionBatchId:l.productionBatchId,warehouseId,quantity:l.quantity,itemNameSnapshot:`${l.flavourSnapshot} ${l.sizeSnapshot}`})),"Available for Packing","Packed","FINISHED_GOODS_PACKED",session,{cartonId:carton.id,reason:`Packed into ${code}`});
      const deduction = new Map(lines.map((l) => [l.productionBatchId, l.quantity]));
      s.batches = s.batches.map((b) => deduction.has(b.id) ? { ...b, remaining: b.remaining - deduction.get(b.id) } : b);
      s.activity.unshift(logEntry("Carton sealed", `${code} — ${carton.totalUnits} units across ${carton.totalSkuCount} SKU(s), stored at ${warehouse.name}`, "packing"));
    });
    return { code };
  }

  /* Stage 4 of the warehouse flow: dispatch is two steps — reserve the
     carton for a destination + specific location (picking), then verify
     & dispatch. Reservation now records both the destination and which
     of its locations, so the log always names an exact address. */
  function reserveCarton(cartonId, destinationId, locationId) {
    const carton = store.cartons.find((c) => c.id === cartonId);
    const dest = store.destinations.map(normalizeDestination).find((d) => d.id === destinationId);
    const loc = dest?.locations.find((l) => l.id === locationId);
    if (!carton || !["Sealed", "Packed"].includes(carton.status) || dest?.status !== "Active" || loc?.status !== "Active") return;
    patch((s) => {
      const ts = now();
      transitionFinishedGoods(s,normalizeCarton(carton,store).lines.map(l=>({skuId:l.skuId||l.productId,productionBatchId:l.productionBatchId,warehouseId:carton.warehouse_id,quantity:l.quantity,itemNameSnapshot:`${l.flavourSnapshot} ${l.sizeSnapshot}`})),"Packed","Reserved","CARTON_RESERVED",session,{cartonId,destinationId,locationId,reason:`Reserved for ${dest.name}`});
      s.cartons = s.cartons.map((c) => c.id === cartonId ? appendCartonActivity({ ...c, status: "Reserved", reserved_destination_id: destinationId, reserved_location_id: locationId, reservedBy: session?.name || "Unknown", reservedById: session?.id || null, reservedAt: ts }, cartonActivity(c.id, "RESERVATION_CREATED", `Reserved for ${dest.name}${loc ? ` — ${loc.label}` : ""}`, session, { destinationId, locationId }, ts)) : c);
      s.activity.unshift(logEntry("Carton reserved", `Box ${carton.code} picked and reserved for ${dest.name}${loc ? ` — ${loc.label}` : ""} — awaiting verification`, "dispatch"));
    });
  }

  function cancelReservation(cartonId) {
    const carton = store.cartons.find((c) => c.id === cartonId);
    patch((s) => {
      const ts = now();
      transitionFinishedGoods(s,normalizeCarton(carton,store).lines.map(l=>({skuId:l.skuId||l.productId,productionBatchId:l.productionBatchId,warehouseId:carton.warehouse_id,quantity:l.quantity,itemNameSnapshot:`${l.flavourSnapshot} ${l.sizeSnapshot}`})),"Reserved","Packed","CARTON_RESERVATION_RELEASED",session,{cartonId,reason:"Reservation cancelled"});
      s.cartons = s.cartons.map((c) => c.id === cartonId ? appendCartonActivity({ ...c, status: "Packed", reserved_destination_id: null, reserved_location_id: null }, cartonActivity(c.id, "RESERVATION_CANCELLED", "Carton reservation cancelled", session, {}, ts)) : c);
      s.activity.unshift(logEntry("Reservation cancelled", `Box ${carton.code} returned to available stock`, "dispatch"));
    });
  }

  function dispatchCarton(cartonId, dispatchDetails = {}) {
    const carton = store.cartons.find((c) => c.id === cartonId);
    if (!carton || carton.status !== "Reserved") return;
    const batch = store.batches.find((b) => b.id === carton.batch_id);
    const product = store.products.find((p) => p.id === batch.product_id);
    const dest = store.destinations.map(normalizeDestination).find((d) => d.id === carton.reserved_destination_id);
    const loc = dest?.locations.find((l) => l.id === carton.reserved_location_id);
    patch((s) => {
      const ts = now();
      const warehouse = store.warehouses.find((w) => w.id === carton.warehouse_id);
      const dispatchId = uid("DIS");
      transitionFinishedGoods(s,normalizeCarton(carton,store).lines.map(l=>({skuId:l.skuId||l.productId,productionBatchId:l.productionBatchId,warehouseId:carton.warehouse_id,quantity:l.quantity,itemNameSnapshot:`${l.flavourSnapshot} ${l.sizeSnapshot}`})),"Reserved","Dispatched","CARTON_DISPATCHED",session,{cartonId,dispatchId,destinationId:carton.reserved_destination_id,locationId:carton.reserved_location_id,reason:`Dispatched to ${dest?.name||"destination"}`});
      s.cartons = s.cartons.map((c) => c.id === cartonId ? appendCartonActivity({ ...c, status: "Dispatched", dispatchedBy: session?.name || "Unknown", dispatchedById: session?.id || null, dispatchedAt: ts, transportProvider: dispatchDetails.transportProvider || "", trackingNumber: dispatchDetails.trackingNumber || "", vehicleNumber: dispatchDetails.vehicleNumber || "", driverName: dispatchDetails.driverName || "", driverPhone: dispatchDetails.driverPhone || "", dispatchNotes: dispatchDetails.dispatchNotes || "", destinationNameSnapshot: dest?.name || "", destinationCodeSnapshot: dest?.destinationCode || "", locationLabelSnapshot: loc?.label || "", deliveryAddressSnapshot: makeDispatchSnapshot(dest, loc).delivery_address_snapshot, destinationContactSnapshot: makeDispatchSnapshot(dest, loc).destination_contact_snapshot, warehouseNameSnapshot: warehouse?.name || c.warehouseNameSnapshot, productSnapshots: (c.lines || []).map((l) => ({ productName: l.productNameSnapshot, flavour: l.flavourSnapshot, size: l.sizeSnapshot, batchCode: l.batchCodeSnapshot, quantity: l.quantity })) }, cartonActivity(c.id, "CARTON_DISPATCHED", `Dispatched${dispatchDetails.transportProvider ? ` through ${dispatchDetails.transportProvider}` : ""}`, session, dispatchDetails, ts)) : c);
      s.dispatches.unshift({ id: dispatchId, cartonId, carton_id: cartonId, warehouseId: carton.warehouse_id, destinationId: carton.reserved_destination_id, destination_id: carton.reserved_destination_id, locationId: carton.reserved_location_id, location_id: carton.reserved_location_id, dispatchedAt: ts, time: ts, dispatchedById: session?.id||null, dispatchedByName: session?.name||"Unknown", transportMode: dispatchDetails.transportMode||"Other", trackingNumber: dispatchDetails.trackingNumber||"", courierOrDriver: dispatchDetails.courierOrDriver||dispatchDetails.driverName||"", vehicleNumber: dispatchDetails.vehicleNumber||"", contactNumber: dispatchDetails.contactNumber||dispatchDetails.driverPhone||"", notes: dispatchDetails.dispatchNotes||"", destinationSnapshot:{name:dest?.name||"",code:dest?.destinationCode||""}, locationSnapshot:makeDispatchSnapshot(dest,loc), cartonSnapshot:{code:carton.code,totalUnits:carton.totalUnits,lines:normalizeCarton(carton,store).lines.map(l=>({...l}))}, ...makeDispatchSnapshot(dest, loc) });
      s.activity.unshift(logEntry("Carton dispatched", `Box ${carton.code} verified and dispatched → ${dest?.name}${loc ? ` — ${loc.label}` : ""}`, "dispatch"));
    });
  }

  function returnCarton(cartonId) {
    const carton = store.cartons.find((c) => c.id === cartonId);
    if (!carton || !["Dispatched", "In Transit", "Delivered"].includes(carton.status)) return;
    patch((s) => {
      const ts = now();
      transitionFinishedGoods(s,normalizeCarton(carton,store).lines.map(l=>({skuId:l.skuId||l.productId,productionBatchId:l.productionBatchId,warehouseId:carton.warehouse_id,quantity:l.quantity,itemNameSnapshot:`${l.flavourSnapshot} ${l.sizeSnapshot}`})),"Dispatched","Returned","FINISHED_GOODS_RETURNED",session,{cartonId,reason:"Carton returned"});
      s.cartons = s.cartons.map((c) => c.id === cartonId ? appendCartonActivity({ ...c, status: "Returned", returnedAt: ts }, cartonActivity(c.id, "CARTON_RETURNED", "Carton returned", session, {}, ts)) : c);
      s.activity.unshift(logEntry("Carton returned", `Box ${carton.code} returned to warehouse`, "dispatch"));
    });
  }

  function advanceCartonStatus(cartonId, nextStatus) {
    const carton = store.cartons.find((c) => c.id === cartonId);
    if (!carton || !canTransitionCarton(carton.status, nextStatus)) return;
    patch((s) => { s.cartons = s.cartons.map((c) => {
      if (c.id !== cartonId) return c;
      const ts = now();
      if (nextStatus === "Delivered") return appendCartonActivity({ ...c, status: nextStatus, deliveredAt: ts }, cartonActivity(c.id, "CARTON_DELIVERED", "Carton delivered", session, {}, ts));
      return { ...c, status: nextStatus, inTransitAt: nextStatus === "In Transit" ? ts : c.inTransitAt };
    }); });
  }

  function recordLabelPrinted(cartonId) {
    patch((s) => { s.cartons = s.cartons.map((c) => c.id === cartonId ? appendCartonActivity(c, cartonActivity(c.id, "LABEL_PRINTED", "Carton label printed", session)) : c); });
  }

  /* Destinations are now created with their category and at least one
     location up front — e.g. category "Corporate Office", name "Google",
     first location "Bangalore Office". Further locations are added later
     via addDestinationLocation. */
  function addDestination(category, name, firstLocationLabel, address, pincode) {
    if (!category || !name.trim()) return;
    patch((s) => {
      const dest = {
        id: uid("DST"),
        category,
        name: name.trim(),
        locations: [{ id: uid("LOC"), label: firstLocationLabel.trim() || "Main location", address: address || "", pincode: pincode || "" }],
      };
      s.destinations.unshift(dest);
      s.activity.unshift(logEntry("Destination added", `${category} — ${dest.name} (${dest.locations[0].label})`, "system"));
    });
  }

  /* Add another physical location under an existing destination — e.g.
     Google already exists with a Bangalore office; this adds Mumbai. */
  function addDestinationLocation(destinationId, label, address, pincode) {
    if (!label.trim()) return;
    const dest = store.destinations.find((d) => d.id === destinationId);
    patch((s) => {
      s.destinations = s.destinations.map((d) =>
        d.id === destinationId
          ? { ...d, locations: [...d.locations, { id: uid("LOC"), label: label.trim(), address: address || "", pincode: pincode || "" }] }
          : d
      );
      s.activity.unshift(logEntry("Destination location added", `${dest?.name} — new location: ${label.trim()}`, "system"));
    });
  }

  /* Extended destination management. The original handlers above remain
     untouched for backward reference, while this page uses guarded model-aware actions. */
  function createManagedDestination(fields) {
    if (Object.keys(validateDestination(fields, store.destinations)).length) return;
    const first = fields.locations?.[0];
    if (!first || Object.keys(validateLocation(first, [])).length) return;
    patch((s) => {
      const ts = now();
      const id = uid("DST");
      const location = normalizeLocation({ ...first, id: uid("LOC"), destinationId: id, isDefault: true, createdAt: ts, updatedAt: ts }, id);
      const dest = normalizeDestination({ ...fields, id, destinationCode: fields.destinationCode.trim().toUpperCase(), name: fields.name.trim(), locations: [location], createdAt: ts, updatedAt: ts });
      s.destinations.unshift(dest);
      s.activity.unshift(logEntry("Destination added", `${dest.category} — ${dest.name} (${location.label})`, "system"));
    });
  }

  function updateManagedDestination(destinationId, fields) {
    if (Object.keys(validateDestination(fields, store.destinations, destinationId)).length) return;
    patch((s) => {
      s.destinations = s.destinations.map((d) => d.id === destinationId ? normalizeDestination({ ...d, ...fields, id: d.id, locations: d.locations, destinationCode: fields.destinationCode.trim().toUpperCase(), updatedAt: now() }) : d);
      s.activity.unshift(logEntry("Destination updated", fields.name, "system"));
    });
  }

  function toggleManagedDestinationStatus(destinationId) {
    patch((s) => { s.destinations = s.destinations.map((d) => d.id === destinationId ? { ...d, status: d.status === "Inactive" ? "Active" : "Inactive", updatedAt: now() } : d); });
  }

  function deleteManagedDestination(destinationId) {
    if (destinationReferences(store, destinationId).referenced) return;
    patch((s) => { s.destinations = s.destinations.filter((d) => d.id !== destinationId); });
  }

  function addManagedLocation(destinationId, fields) {
    const dest = store.destinations.map(normalizeDestination).find((d) => d.id === destinationId);
    if (!dest || Object.keys(validateLocation(fields, dest.locations)).length) return;
    patch((s) => { s.destinations = s.destinations.map((d) => d.id === destinationId ? {
      ...d,
      locations: enforceDefaultLocation([...d.locations, normalizeLocation({ ...fields, id: uid("LOC"), destinationId, isDefault: false, createdAt: now(), updatedAt: now() }, destinationId)]),
      updatedAt: now(),
    } : d); });
  }

  function updateManagedLocation(destinationId, locationId, fields) {
    const dest = store.destinations.map(normalizeDestination).find((d) => d.id === destinationId);
    if (!dest || Object.keys(validateLocation(fields, dest.locations, locationId)).length) return;
    patch((s) => { s.destinations = s.destinations.map((d) => d.id === destinationId ? {
      ...d,
      locations: enforceDefaultLocation(d.locations.map((l) => l.id === locationId ? normalizeLocation({ ...l, ...fields, id: l.id, destinationId, updatedAt: now() }, destinationId) : l)),
      updatedAt: now(),
    } : d); });
  }

  function setManagedDefaultLocation(destinationId, locationId) {
    patch((s) => { s.destinations = s.destinations.map((d) => d.id === destinationId ? { ...d, locations: d.locations.map((l) => ({ ...l, isDefault: l.id === locationId && l.status === "Active" })), updatedAt: now() } : d); });
  }

  function toggleManagedLocationStatus(destinationId, locationId) {
    patch((s) => { s.destinations = s.destinations.map((d) => {
      if (d.id !== destinationId) return d;
      const locations = d.locations.map((l) => l.id === locationId ? { ...l, status: l.status === "Inactive" ? "Active" : "Inactive", updatedAt: now() } : l);
      return { ...d, locations: enforceDefaultLocation(locations), updatedAt: now() };
    }); });
  }

  function deleteManagedLocation(destinationId, locationId) {
    const dest = store.destinations.find((d) => d.id === destinationId);
    if (!dest || dest.locations.length <= 1 || locationReferences(store, locationId).referenced) return;
    patch((s) => { s.destinations = s.destinations.map((d) => d.id === destinationId ? { ...d, locations: enforceDefaultLocation(d.locations.filter((l) => l.id !== locationId)), updatedAt: now() } : d); });
  }

  /* Warehouses are their own registry — full operational detail, not
     just a name, so "who runs this place and how big is it" is always
     on record and selectable when packing a carton.
     `address`/`pincode`/`manager`/`headcount`/`notes` are kept as the
     original field names (not renamed to addressLine/managerName) since
     Orders already reads warehouse.address, warehouse.pincode, and
     warehouse.name directly for the pack-a-carton picker and carton
     labels — renaming them would silently break those. New fields are
     purely additive. */
  function addWarehouse(fields) {
    if (!fields.name?.trim()) return;
    patch((s) => {
      const ts = now();
      const warehouse = {
        id: uid("WH"),
        warehouseCode: fields.warehouseCode?.trim().toUpperCase() || "",
        name: fields.name.trim(),
        warehouseType: fields.warehouseType || "OTHER",
        status: fields.status || "ACTIVE",
        address: fields.address || "",
        city: fields.city || "",
        state: fields.state || "",
        pincode: fields.pincode || "",
        manager: fields.manager || "",
        managerPhone: fields.managerPhone || "",
        managerEmail: fields.managerEmail || "",
        totalCapacity: Number(fields.totalCapacity) || 0,
        usedCapacity: Number(fields.usedCapacity) || 0,
        headcount: Number(fields.headcount) || 0,
        rackCount: Number(fields.rackCount) || 0,
        notes: fields.notes || "",
        createdAt: ts,
        updatedAt: ts,
      };
      s.warehouses.unshift(warehouse);
      s.activity.unshift(logEntry(
        "Warehouse added",
        `${warehouse.name}${warehouse.warehouseCode ? ` (${warehouse.warehouseCode})` : ""}${warehouse.city ? ` — ${warehouse.city}${warehouse.state ? `, ${warehouse.state}` : ""}` : ""}${warehouse.manager ? ` · managed by ${warehouse.manager}` : ""}`,
        "system"
      ));
    });
  }

  function updateWarehouse(id, fields) {
    patch((s) => {
      const existing = s.warehouses.find((w) => w.id === id);
      if (!existing) return;
      Object.assign(existing, fields, { updatedAt: now() });
      s.activity.unshift(logEntry("Warehouse updated", `${existing.name}${existing.warehouseCode ? ` (${existing.warehouseCode})` : ""}`, "system"));
    });
  }

  /* Deactivating/reactivating never removes history — it's purely a
     status flip, so anything already linked (cartons stored there) stays
     linked and visible. */
  function changeWarehouseStatus(id, status) {
    patch((s) => {
      const w = s.warehouses.find((x) => x.id === id);
      if (!w) return;
      w.status = status;
      w.updatedAt = now();
      s.activity.unshift(logEntry(
        status === "ACTIVE" ? "Warehouse activated" : "Warehouse deactivated",
        `${w.name}${w.warehouseCode ? ` (${w.warehouseCode})` : ""}`,
        "system"
      ));
    });
  }

  /* Deletion is blocked if any carton still references this warehouse —
     deleting it would silently orphan that carton's warehouse_id and
     corrupt its label/history. Deactivating is the correct move for a
     warehouse with real history; delete is only for a warehouse added by
     mistake that nothing has ever used. */
  function deleteWarehouse(id) {
    const linked = store.cartons.some((c) => c.warehouse_id === id);
    if (linked) return { ok: false, reason: "linked" };
    const w = store.warehouses.find((x) => x.id === id);
    patch((s) => {
      s.warehouses = s.warehouses.filter((x) => x.id !== id);
      s.activity.unshift(logEntry("Warehouse deleted", `${w?.name || "Warehouse"}${w?.warehouseCode ? ` (${w.warehouseCode})` : ""}`, "system"));
    });
    return { ok: true };
  }


  /* Stage 1 of the warehouse flow: receiving does NOT add stock directly.
     A delivery arrives with a GRN number as a pending receipt, and only an
     explicit quality approval moves it into stock — with a rack/shelf/bin
     assignment. A rejection records why and adds nothing. */
  function receiveRaw(materialId, qty, supplier) {
    const material = store.rawMaterials.find((m) => m.id === materialId);
    if (!material || !qty) return;
    patch((s) => {
      s.grnCounter = (s.grnCounter || 0) + 1;
      const grn = `GRN-${String(s.grnCounter).padStart(3, "0")}`;
      s.pendingReceipts.unshift({ id: uid("RCV"), grn, material_id: materialId, qty, supplier: supplier || "", receivedAt: now() });
      s.activity.unshift(logEntry("Delivery received", `${grn}: ${qty} ${material.unit} ${material.name}${supplier ? ` from ${supplier}` : ""} — awaiting quality check`, "inventory"));
    });
  }

  function approveReceipt(receiptId, bin) {
    const receipt = store.pendingReceipts.find((r) => r.id === receiptId);
    if (!receipt) return;
    const material = store.rawMaterials.find((m) => m.id === receipt.material_id);
    patch((s) => {
      s.pendingReceipts = s.pendingReceipts.filter((r) => r.id !== receiptId);
      applyStockReceipt(s, { itemId: receipt.material_id, quantity: receipt.qty, unitOfMeasure: material.unit, reason: `Approved receipt ${receipt.grn}` }, session);
      const binNote = bin ? `, stored at ${bin}` : "";
      if (material.tracked) {
        const existingLots = s.materialLots.filter((l) => l.material_id === receipt.material_id);
        const code = `${lotPrefix(material.name)}-${String(existingLots.length + 1).padStart(3, "0")}`;
        s.materialLots.unshift({ id: uid("LOT"), material_id: receipt.material_id, code, qty: receipt.qty, remaining: receipt.qty, supplier: receipt.supplier || "Not specified", receivedAt: now(), bin: bin || "" });
        s.activity.unshift(logEntry("Quality check passed", `${receipt.grn}: ${receipt.qty} ${material.unit} ${material.name} approved into stock as lot ${code}${binNote}`, "inventory"));
      } else {
        s.activity.unshift(logEntry("Quality check passed", `${receipt.grn}: ${receipt.qty} ${material.unit} ${material.name} approved into stock${binNote}`, "inventory"));
      }
    });
  }

  function rejectReceipt(receiptId, reason) {
    const receipt = store.pendingReceipts.find((r) => r.id === receiptId);
    if (!receipt) return;
    const material = store.rawMaterials.find((m) => m.id === receipt.material_id);
    patch((s) => {
      s.pendingReceipts = s.pendingReceipts.filter((r) => r.id !== receiptId);
      s.activity.unshift(logEntry("Quality check failed", `${receipt.grn}: ${receipt.qty} ${material.unit} ${material.name}${receipt.supplier ? ` from ${receipt.supplier}` : ""} rejected — ${reason || "no reason given"}. Returned to supplier / disposed; nothing added to stock.`, "inventory"));
    });
  }

  function manuallyAdjustMaterial(materialId, quantity, adjustmentDirection, reason) {
    if (session?.role !== "Admin" || !reason?.trim()) return { error: "Admin access and a reason are required." };
    let result;
    patch((s) => { result = adjustStock(s, { itemId: materialId, quantity, adjustmentDirection, reason: reason.trim() }, session); });
    return result;
  }
  function createStockReceiptRecord(fields) { let result; patch((s) => { result = createReceipt(s, fields, session); }); return result; }
  function inspectStockReceipt(receiptId, fields) { let result; patch((s) => { result = inspectReceipt(s, receiptId, fields, session); }); return result; }
  function resolveReceiptQuarantine(receiptId, action, quantity, reason) { let result; patch((s) => { result = resolveQuarantine(s, receiptId, action, quantity, reason, session); }); return result; }
  function processRejectedReceipt(receiptId, action, quantity, details) { let result; patch((s) => { result = disposeRejected(s, receiptId, action, quantity, details, session); }); return result; }

  function addProduct(lineId, newLineName, flavour, size, code) {
    if (!flavour || !size) return;
    patch((s) => {
      let finalLineId = lineId;
      if (lineId === "__new__") {
        const codeBase = newLineName.trim().replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "PL";
        const code = s.productLines.some((l) => l.code === codeBase) ? `${codeBase}${s.productLines.length + 1}` : codeBase;
        const ts = now();
        const newLine = { id: uid("LINE"), code, name: newLineName.trim(), description: "", status: "Active", createdAt: ts, updatedAt: ts };
        s.productLines.unshift(newLine);
        finalLineId = newLine.id;
        s.activity.unshift(logEntry("Product line created", `${newLine.name} — a new product line, separate from every existing one`, "system"));
      }
      const lineName = s.productLines.find((l) => l.id === finalLineId)?.name || "?";
      const existingForFlavour = s.products.find((p) => p.line_id === finalLineId && p.flavour.toLowerCase() === flavour.toLowerCase());
      const finalCode = existingForFlavour ? existingForFlavour.code : code || "000";
      s.products.unshift(applyOfficialVariantFields({ id: uid("PRD"), line_id: finalLineId, flavour, size, code: finalCode, lotCodePrefix: finalCode, retailBarcode: "" }));
      s.activity.unshift(logEntry("Product added", `${lineName} — ${flavour} · ${size}, code ${finalCode}`, "system"));
    });
  }

  /* Edit any field of an existing product inline — flavour, size, or code.
     Logs what changed so the audit trail stays complete. */
  function editProduct(productId, changes) {
    const product = store.products.find((p) => p.id === productId);
    const line = store.productLines.find((l) => l.id === product?.line_id);
    if (changes.retailBarcode !== undefined) {
      const barcode = changes.retailBarcode.trim();
      if (!isValidRetailEan13(barcode)) return;
      if (store.products.some((p) => p.id !== productId && p.retailBarcode === barcode)) return;
    }
    patch((s) => {
      s.products = s.products.map((p) => {
        if (p.id !== productId) return p;
        const syncedChanges = changes.lotCodePrefix !== undefined ? { ...changes, code: changes.lotCodePrefix } : changes;
        return applyOfficialVariantFields({ ...p, ...syncedChanges });
      });
      const changed = Object.entries(changes).map(([k, v]) => `${k}: "${product[k]}" → "${v}"`).join(", ");
      s.activity.unshift(logEntry("Product edited", `${line?.name} — ${product.flavour} · ${product.size}: ${changed}`, "system"));
    });
  }

  /* Edit any field of a product line (currently: name). */
  function editProductLine(lineId, name) {
    const line = store.productLines.find((l) => l.id === lineId);
    patch((s) => {
      s.productLines = s.productLines.map((l) => l.id === lineId ? { ...l, name } : l);
      s.activity.unshift(logEntry("Product line renamed", `"${line?.name}" → "${name}"`, "system"));
    });
  }

  function saveProductLineMaster(values) { let result={success:true}; patch(s=>{const before=s.productLines.find(x=>x.id===values.id);const next={...before,...values,id:values.id||uid("LINE"),code:values.code.trim().toUpperCase(),name:values.name.trim(),createdAt:before?.createdAt||now(),updatedAt:now()};s.productLines=before?s.productLines.map(x=>x.id===next.id?next:x):[next,...s.productLines];auditMaster(s,before?"PRODUCT_LINE_UPDATED":"PRODUCT_LINE_CREATED",next.id,before,next,session);});return result; }
  function saveParentProduct(values) { let result={success:true}; patch(s=>{const before=s.productMasters.find(x=>x.id===values.id);const next={...before,...values,id:values.id||uid("PRODUCT"),name:values.name.trim(),flavour:values.flavour.trim(),createdAt:before?.createdAt||now(),updatedAt:now()};s.productMasters=before?s.productMasters.map(x=>x.id===next.id?next:x):[next,...s.productMasters];s.products=s.products.map(x=>x.productId===next.id?{...x,productName:next.name,flavour:next.flavour||next.name}:x);auditMaster(s,before?"PRODUCT_UPDATED":"PRODUCT_CREATED",next.id,before,next,session);});return result; }
  function saveSkuMaster(values) { let result={success:true}; patch(s=>{const before=s.products.find(x=>x.id===values.id),parent=s.productMasters.find(x=>x.id===values.productId);const size=displayPackSize(values.packSizeValue,values.packSizeUnit);const next={...before,...values,id:values.id||uid("SKU"),productLineId:parent.productLineId,line_id:parent.productLineId,productName:parent.name,flavour:parent.flavour||parent.name,skuCode:values.skuCode.trim().toUpperCase(),retailBarcode:String(values.retailBarcode||""),lotCodePrefix:String(values.lotCodePrefix||""),code:String(values.lotCodePrefix||""),packSizeValue:Number(values.packSizeValue),displayPackSize:size,packSize:size,size,unitWeight:Number(values.packSizeValue),unitWeightUom:values.packSizeUnit,createdAt:before?.createdAt||now(),updatedAt:now()};s.products=before?s.products.map(x=>x.id===next.id?next:x):[next,...s.products];auditMaster(s,before?"SKU_UPDATED":"SKU_CREATED",next.id,before,next,session);});return result; }
  function toggleMaster(kind,id){patch(s=>{const key=kind==="line"?"productLines":kind==="product"?"productMasters":"products",before=s[key].find(x=>x.id===id),next={...before,status:before.status==="Active"?"Inactive":"Active",updatedAt:now()};s[key]=s[key].map(x=>x.id===id?next:x);auditMaster(s,`${kind.toUpperCase()}_${next.status.toUpperCase()}`,id,before,next,session);});}

  /* Add a raw material — now accepts an optional `flavours` array so
     accountability captures exactly what scope the material was created
     with: shared across the whole line, or specific to one flavour. */
  function addRawMaterial(lineId, name, unit, reorderAt, tracked, flavours) {
    if (!name || !lineId) return;
    const lineName = store.productLines.find((l) => l.id === lineId)?.name || "?";
    const scopeNote = flavours && flavours.length ? `flavour: ${flavours.join(", ")}` : "shared across all flavours";
    patch((s) => {
      const base = name.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase() || "MAT"; const materialCode = s.rawMaterials.some((m) => m.materialCode === base) ? `${base}-${s.rawMaterials.length + 1}` : base; const ts = now();
      s.rawMaterials.unshift({ id: uid("RM"), materialCode, line_id: lineId, name, category: "Other", unitOfMeasure: unit, unit, stock: 0, applicabilityType: "Selected Product Lines", applicableProductLineIds: [lineId], applicableSkuIds: [], lotTrackingRequired: tracked, expiryTrackingRequired: false, reorderPoint: reorderAt || 0, reorderAt: reorderAt || 0, minimumStock: 0, maximumStock: 0, status: "Active", defaultSupplier: "", storageConditions: "", tracked, flavours: flavours || null, createdAt: ts, updatedAt: ts });
      s.activity.unshift(logEntry("Material added", `${name} (${unit}) for ${lineName} — ${scopeNote} — ${tracked ? "lot tracked" : "not tracked"}`, "system"));
    });
  }

  function saveMaterialMaster(fields, existingId = null) {
    const duplicate = store.rawMaterials.some((m) => m.id !== existingId && String(m.materialCode || "").toUpperCase() === fields.materialCode.toUpperCase());
    if (duplicate) return { error: "Material code already exists." };
    patch((s) => {
      const ts = now();
      if (existingId) s.rawMaterials = s.rawMaterials.map((m) => m.id === existingId ? normalizeMaterial({ ...m, ...fields, id: m.id, stock: m.stock, createdAt: m.createdAt, updatedAt: ts, line_id: fields.applicabilityType === "Selected Product Lines" && fields.applicableProductLineIds.length === 1 ? fields.applicableProductLineIds[0] : m.line_id, unit: fields.unitOfMeasure, reorderAt: fields.reorderPoint, tracked: fields.lotTrackingRequired }) : m);
      else s.rawMaterials.unshift(normalizeMaterial({ ...fields, id: uid("RM"), stock: 0, unit: fields.unitOfMeasure, reorderAt: fields.reorderPoint, tracked: fields.lotTrackingRequired, line_id: fields.applicabilityType === "Selected Product Lines" && fields.applicableProductLineIds.length === 1 ? fields.applicableProductLineIds[0] : null, createdAt: ts, updatedAt: ts }));
      s.activity.unshift(logEntry(existingId ? "Material updated" : "Material added", `${fields.materialCode} — ${fields.name}`, "inventory"));
    });
    return { success: true };
  }

  /* Recipes are keyed by line + size + flavour so two different flavours at
     the same pack size never collide — saving a recipe for a new flavour
     must never silently overwrite another flavour's recipe at that size. */
  function saveRecipe(lineId, size, flavour, items) {
    const lineName = store.productLines.find((l) => l.id === lineId)?.name || "?";
    patch((s) => {
      const existing = s.recipes.find((r) => r.line_id === lineId && r.size === size && r.flavour === flavour);
      if (existing) {
        existing.items = items;
      } else {
        s.recipes.push({ id: uid("RCP"), line_id: lineId, size, flavour, items });
      }
      const summary = items
        .map((it) => {
          const m = s.rawMaterials.find((mm) => mm.id === it.material_id);
          return `${it.qtyPerUnit} ${m?.unit || ""} ${m?.name || "?"}`;
        })
        .join(", ");
      s.activity.unshift(logEntry("Recipe saved", `${lineName} · ${flavour} · ${size} — per unit: ${summary}`, "production"));
    });
  }

  function addStaff(name, email, role) {
    patch((s) => {
      s.staff.unshift({ id: uid("STF"), name, email, role });
      s.activity.unshift(logEntry("Staff added", `${name} — ${role}`, "system"));
    });
  }

  if (!session) {
    return <SessionPicker staff={store.staff} onSelect={setSession} />;
  }

  const NAV = [
    { key: "dashboard", label: "Dashboard", icon: "home" },
    { key: "inventory", label: "Inventory", icon: "box" },
    { key: "production", label: "Production", icon: "layers" },
    { key: "dispatch", label: "Orders", icon: "truck" },
    { key: "destinations", label: "Destinations", icon: "truck" },
    { key: "warehouses", label: "Warehouses", icon: "box" },
    { key: "history", label: "Accountability", icon: "clipboard" },
    { key: "settings", label: "Settings", icon: "gear" },
  ];

  const CREATE_ITEMS = [
    { label: "Manufacturing batch", target: "production", hint: "Opens the batch form in Production" },
    { label: "Product (flavour + size)", target: "inventory", action: () => setShowAddProduct(true), hint: "Opens the new-product form" },
    { label: "Raw material", target: "inventory", action: () => setShowAddMaterial(true), hint: "Opens the new-material form" },
    { label: "Destination", target: "destinations", hint: "Opens the destination form in Destinations" },
    { label: "Warehouse", target: "warehouses", hint: "Opens the warehouse form in Warehouses" },
    { label: "Staff member", target: "settings", hint: "Opens the staff form in Settings" },
  ];

  const initials = session.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="premium-app" style={{ minHeight: "100vh", background: PAPER, fontFamily: SANS, color: INK }} onClick={() => { setShowCreateMenu(false); setShowUserMenu(false); }}>
      <style>{FONT_IMPORT}</style>

      {/* thin utility strip — hidden on mobile to save vertical space */}
      {!isMobile && (
        <div className="premium-utility" style={{ background: "#fff", borderBottom: `1px solid ${LINE}`, padding: "7px 24px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5, color: SLATE }}>
          <div className="portal-topbar-title"><b>TraceNut</b><span>Operations Management</span></div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: AMBER, display: "inline-block" }} />
            Prototype — data lives in this browser tab and resets on refresh
          </div>
          <div>{new Date().toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</div>
        </div>
      )}

      {/* main nav — full horizontal bar on desktop, compact top bar + fixed bottom tab bar on mobile */}
      <div className="premium-nav" style={{ background: NAVY, padding: isMobile ? "0 16px" : "0 24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div className="premium-nav-main" style={{ display: "flex", alignItems: "center" }}>
          <div className="premium-logo-panel" style={{ fontSize: 18, fontWeight: 800, color: "#fff", marginRight: isMobile ? 0 : 24, letterSpacing: 0.2, padding: isMobile ? "8px 0" : 0 }}>
            <span className="premium-official-logo"><img src={nutrithyHorizontalLogo} alt="Nutrithy Wellness" /></span>
          </div>
          {!isMobile && NAV.map((n) => (
            <div
              className={`premium-nav-item ${tab === n.key ? "is-active" : ""}`}
              key={n.key}
              onClick={() => setTab(n.key)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTab(n.key); } }}
              role="button"
              tabIndex={0}
              aria-current={tab === n.key ? "page" : undefined}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 3,
                padding: "12px 16px",
                cursor: "pointer",
                borderBottom: tab === n.key ? `2.5px solid ${BLUE}` : "2.5px solid transparent",
                color: tab === n.key ? "#fff" : "#9aa7bc",
              }}
            >
              <Icon name={n.icon} size={18} />
              <div style={{ fontSize: 11, fontWeight: 600 }}>{n.label}</div>
            </div>
          ))}
        </div>

        <div className="premium-nav-actions" style={{ display: "flex", alignItems: "center", gap: isMobile ? 8 : 10, position: "relative" }}>
          <button className="portal-notification-button" type="button" aria-label="Notifications">
            <Icon name="clipboard" size={17} />
            <span />
          </button>
          <div style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
            <Button
              kind="primary"
              onClick={() => setShowCreateMenu((v) => !v)}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: isMobile ? "7px 10px" : "9px 16px" }}
            >
              <Icon name="plus" size={14} color="#fff" /> {!isMobile && "Create"}
            </Button>
            {showCreateMenu && (
              <div style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, background: "#fff", borderRadius: 8, boxShadow: "0 12px 30px rgba(14,27,46,0.25)", width: 220, maxWidth: "80vw", overflow: "hidden", zIndex: 150 }}>
                {CREATE_ITEMS.map((c) => (
                  <div
                    key={c.label}
                    onClick={() => {
                      setTab(c.target);
                      if (c.action) c.action();
                      setShowCreateMenu(false);
                    }}
                    style={{ padding: "11px 16px", fontSize: 13, cursor: "pointer", color: INK, borderBottom: `1px solid ${LINE}` }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = PAPER)}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "#fff")}
                  >
                    <div style={{ fontWeight: 600 }}>{c.label}</div>
                    {c.hint && <div style={{ fontSize: 11, color: SLATE, marginTop: 1 }}>{c.hint}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="portal-user-control" style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
            {!isMobile && <div className="portal-user-copy"><b>{session.name}</b><span>{session.role}</span></div>}
            <div className="premium-user-avatar"
              onClick={() => setShowUserMenu((v) => !v)}
              style={{ width: 34, height: 34, borderRadius: 99, background: BLUE, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12.5, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
            >
              {initials}
            </div>
            {showUserMenu && (
              <div style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, background: "#fff", borderRadius: 8, boxShadow: "0 12px 30px rgba(14,27,46,0.25)", width: 220, maxWidth: "80vw", padding: 16, zIndex: 150 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{session.name}</div>
                <div style={{ fontSize: 11.5, color: SLATE, marginBottom: 12 }}>{session.role} · {session.email}</div>
                <button
                  onClick={() => { setSession(null); setShowUserMenu(false); }}
                  style={{ width: "100%", textAlign: "left", border: "none", background: "none", color: BLUE, fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: "6px 0" }}
                >
                  Switch user →
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* content — extra bottom padding on mobile so content never sits under the fixed bottom tab bar */}
      <main className="premium-content" style={{ padding: isMobile ? "16px 14px 78px" : "30px 32px" }}>
        {tab === "dashboard" && <PremiumDashboard store={store} setTab={setTab} />}
        {tab === "inventory" && (
          <Inventory
            store={store}
            currentUser={session}
            setTab={setTab}
            onReceiveRaw={receiveRaw}
            onApproveReceipt={approveReceipt}
            onRejectReceipt={rejectReceipt}
            onAdjustMaterial={manuallyAdjustMaterial}
            onCreateReceipt={createStockReceiptRecord}
            onInspectReceipt={inspectStockReceipt}
            onResolveQuarantine={resolveReceiptQuarantine}
            onProcessRejected={processRejectedReceipt}
            onRequestAddMaterial={() => setShowAddMaterial(true)}
            onEditMaterial={(material) => { setEditingMaterial(material); setShowAddMaterial(true); }}
            onRequestAddProduct={() => setShowAddProduct(true)}
            onEditProduct={editProduct}
            onEditProductLine={editProductLine}
            onSaveProductLine={saveProductLineMaster}
            onSaveParentProduct={saveParentProduct}
            onSaveSku={saveSkuMaster}
            onToggleMaster={toggleMaster}
          />
        )}
        {tab === "production" && (
          <Production
            store={store}
            onCreateBatch={createBatch}
            onAdvanceBatch={advanceBatch}
            onConfirmActual={confirmActualQty}
            onSaveRecipe={saveRecipe}
            onCompleteInspection={completeInspection}
            onCompleteRework={completeRework}
            onRegisterExistingStock={registerExistingStock}
          />
        )}
        {tab === "dispatch" && (
          <Orders
            store={store}
            onPackCarton={packCarton}
            onSealCarton={sealMixedCarton}
            onReserve={reserveCarton}
            onCancelReserve={cancelReservation}
            onDispatch={dispatchCarton}
            onReturn={returnCarton}
            onAdvanceStatus={advanceCartonStatus}
            onLabelPrinted={recordLabelPrinted}
            setTab={setTab}
          />
        )}
        {tab === "destinations" && (
          <DestinationsPage
            destinations={normalizeDestinations(store.destinations)}
            actions={{
              addDestination: createManagedDestination,
              updateDestination: updateManagedDestination,
              toggleDestinationStatus: toggleManagedDestinationStatus,
              deleteDestination: deleteManagedDestination,
              addLocation: addManagedLocation,
              updateLocation: updateManagedLocation,
              setDefaultLocation: setManagedDefaultLocation,
              toggleLocationStatus: toggleManagedLocationStatus,
              deleteLocation: deleteManagedLocation,
            }}
            references={(id) => destinationReferences(store, id)}
            locationReferences={(id) => locationReferences(store, id)}
            ui={{ Card, Button, Field, Pill, inputStyle, isMobile, colors: { BLUE, SLATE, LINE, RED, AMBER, INK } }}
          />
        )}
        {tab === "warehouses" && (
          <Warehouses
            store={store}
            onAddWarehouse={addWarehouse}
            onUpdateWarehouse={updateWarehouse}
            onChangeWarehouseStatus={changeWarehouseStatus}
            onDeleteWarehouse={deleteWarehouse}
          />
        )}
        {tab === "history" && <Accountability store={store} />}
        {tab === "settings" && <Settings store={store} onAddStaff={addStaff} />}
      </main>

      {/* Fixed bottom tab bar — mobile only. Scrolls horizontally if it ever
          doesn't fit, so adding more tabs later never breaks the layout. */}
      {isMobile && (
        <div className="premium-mobile-nav"
          style={{
            position: "fixed",
            bottom: 0,
            left: 0,
            right: 0,
            background: NAVY,
            borderTop: `1px solid ${NAVY_LINE}`,
            display: "flex",
            overflowX: "auto",
            zIndex: 100,
            paddingBottom: "env(safe-area-inset-bottom, 0px)",
          }}
        >
          {NAV.map((n) => (
            <div
              key={n.key}
              onClick={() => setTab(n.key)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTab(n.key); } }}
              role="button"
              tabIndex={0}
              aria-current={tab === n.key ? "page" : undefined}
              style={{
                flex: "1 0 64px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
                padding: "8px 4px 7px",
                cursor: "pointer",
                color: tab === n.key ? "#fff" : "#8b98ae",
              }}
            >
              <Icon name={n.icon} size={18} />
              <div style={{ fontSize: 9.5, fontWeight: 600, whiteSpace: "nowrap" }}>{n.label}</div>
            </div>
          ))}
        </div>
      )}

      {showAddProduct && (
        <AddProductModal
          productLines={store.productLines}
          products={store.products}
          onClose={() => setShowAddProduct(false)}
          onAdd={(lineId, newLineName, flavour, size, code) => {
            addProduct(lineId, newLineName, flavour, size, code);
            setShowAddProduct(false);
          }}
        />
      )}
      {showAddMaterial && (
        <MaterialForm
          material={editingMaterial}
          materials={store.rawMaterials}
          productLines={store.productLines}
          products={store.products}
          onClose={() => { setShowAddMaterial(false); setEditingMaterial(null); }}
          onSave={(fields) => { const result = saveMaterialMaster(fields, editingMaterial?.id); if (!result.error) { setShowAddMaterial(false); setEditingMaterial(null); } }}
          ui={{ Modal, Button, Field, inputStyle, colors: { SLATE, LINE, RED, AMBER } }}
        />
      )}
    </div>
  );
}

export default function TraceNutFinal() {
  return (
    <ErrorBoundary>
      <TraceNutApp />
    </ErrorBoundary>
  );
}

/* ============================================================
   DASHBOARD
   ============================================================ */
function Dashboard({ store, setTab }) {
  const isMobile = useIsMobile();
  const lowStock = store.rawMaterials.filter((m) => m.stock < m.reorderAt);
  return (
    <div>
      <div style={{ fontSize: 24, fontWeight: 800, marginBottom: 3 }}>Dashboard</div>
      <div style={{ fontSize: 13, color: SLATE, marginBottom: 22 }}>Raw material to dispatch, in one honest view.</div>

      <FlowLedger store={store} setTab={setTab} />

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1.3fr 1fr", gap: 20 }}>
        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Recent activity</div>
            <Button kind="ghost" onClick={() => setTab("history")}>Full log →</Button>
          </div>
          {store.activity.slice(0, 7).map((a) => (
            <div key={a.id} style={{ display: "flex", justifyContent: "space-between", padding: "11px 0", borderBottom: `1px solid ${LINE}` }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{a.action}</div>
                <div style={{ fontSize: 12, color: SLATE }}>{a.detail}</div>
                <div style={{ fontSize: 10.5, color: SLATE, marginTop: 2 }}>by {a.user}</div>
              </div>
              <div style={{ textAlign: "right", fontSize: 10.5, color: SLATE, flexShrink: 0, paddingLeft: 10 }}>{fmtTime(a.time)}</div>
            </div>
          ))}
        </Card>

        <Card>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Needs attention</div>
          <div style={{ fontSize: 12, color: SLATE, marginBottom: 14 }}>Raw materials below reorder point.</div>
          {lowStock.length === 0 && <div style={{ padding: "20px 0", textAlign: "center", color: GREEN, fontSize: 13 }}>✓ Everything's stocked</div>}
          {lowStock.map((m) => (
            <div key={m.id} style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: `1px solid ${LINE}` }}>
              <span style={{ fontSize: 13 }}>{m.name}</span>
              <Pill text={`${m.stock} ${m.unit} left`} tone="warn" />
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

/* ============================================================
   INVENTORY
   ============================================================ */
function PremiumDashboard({ store, setTab }) {
  const lowStock = store.rawMaterials.filter((m) => m.stock < m.reorderAt);
  const activeBatches = store.batches.filter((b) => b.stage !== "Sealed");
  const finishedUnits = store.batches.reduce((sum, b) => sum + Number(b.remaining || 0), 0);
  const packedCartons = store.cartons.filter((c) => ["Sealed", "Packed", "Reserved"].includes(c.status)).length;
  const pendingDispatch = store.cartons.filter((c) => ["Sealed", "Packed", "Reserved"].includes(c.status)).length;
  const pendingQc = (store.pendingReceipts || []).filter((r) => r.qualityStatus === "Pending Inspection").length;
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const quickActions = [
    ["Receive Stock", "Log materials and supplier lots", "inventory", "box"],
    ["Create Batch", "Start a traceable production run", "production", "layers"],
    ["Inspect Finished Goods", "Review quality and release stock", "inventory", "clipboard"],
    ["Create Carton", "Pack approved finished goods", "dispatch", "box"],
    ["Dispatch Carton", "Reserve and ship an order", "dispatch", "truck"],
    ["Add Warehouse", "Register an operating location", "warehouses", "home"],
    ["Add Destination", "Create a delivery destination", "destinations", "plus"],
  ];
  return (
    <div className="dashboard-page">
      <section className="dashboard-hero">
        <div>
          <div className="dashboard-eyebrow">Operations command center</div>
          <h1>Good day, team.</h1>
          <p>Inventory, production and dispatch—connected in one traceable flow.</p>
          <div className="dashboard-context"><span /> All warehouse locations <i>•</i> {today}</div>
        </div>
        <Button kind="primary" onClick={() => setTab("inventory")} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><Icon name="plus" size={15} color="#fff" /> Receive stock</Button>
      </section>
      <section className="dashboard-kpis" aria-label="Operational key metrics">
        {[
          ["Raw materials", store.rawMaterials.length, "materials tracked", "inventory", "box", "rose"],
          ["Active batches", activeBatches.length, "currently in production", "production", "layers", "plum"],
          ["Finished goods", finishedUnits, "units available", "inventory", "clipboard", "green"],
          ["Packed cartons", packedCartons, "ready or reserved", "dispatch", "box", "navy"],
          ["Pending dispatch", pendingDispatch, "awaiting movement", "dispatch", "truck", "amber"],
          ["Low-stock alerts", lowStock.length, lowStock.length ? "requires attention" : "all stock healthy", "inventory", "clipboard", lowStock.length ? "red" : "green"],
        ].map(([label, value, helper, target, icon, tone]) => (
          <button className={`dashboard-kpi tone-${tone}`} key={label} onClick={() => setTab(target)}>
            <span className="kpi-icon"><Icon name={icon} size={18} /></span>
            <span className="kpi-copy"><small>{label}</small><strong>{value}</strong><em>{helper}</em></span>
            <span className="kpi-arrow">↗</span>
          </button>
        ))}
      </section>
      <FlowLedger store={store} setTab={setTab} />
      <section className="dashboard-section">
        <div className="section-heading"><div><span>Move work forward</span><h2>Quick actions</h2></div><p>Shortcuts into your most-used operational workflows.</p></div>
        <div className="quick-action-grid">
          {quickActions.map(([label, helper, target, icon], index) => (
            <button key={label} className="quick-action" onClick={() => setTab(target)} style={{ "--delay": `${index * 35}ms` }}>
              <span className="quick-icon"><Icon name={icon} size={20} /></span><span><b>{label}</b><small>{helper}</small></span><em>→</em>
            </button>
          ))}
        </div>
      </section>
      <section className="dashboard-section">
        <div className="section-heading"><div><span>Live operating picture</span><h2>Operations overview</h2></div><p>Every layer remains connected to its source records.</p></div>
        <div className="operations-grid">
          {[
            ["Inventory", `${store.rawMaterials.length} materials`, lowStock.length ? `${lowStock.length} low-stock alerts` : "Healthy stock position", "inventory", 82],
            ["Production", `${activeBatches.length} active batches`, `${store.batches.length} batches recorded`, "production", activeBatches.length ? 58 : 8],
            ["Finished goods", `${finishedUnits} units`, pendingQc ? `${pendingQc} pending inspection` : "No pending QC", "inventory", finishedUnits ? 66 : 8],
            ["Cartons", `${packedCartons} packed`, `${store.cartons.length} total cartons`, "dispatch", packedCartons ? 64 : 8],
            ["Dispatch", `${pendingDispatch} pending`, `${store.dispatches.length} dispatch records`, "dispatch", pendingDispatch ? 48 : 8],
          ].map(([label, value, helper, target, progress]) => (
            <button className="operation-card" key={label} onClick={() => setTab(target)}>
              <span><b>{label}</b><em>{value}</em></span><small>{helper}</small><i><span style={{ width: `${progress}%` }} /></i>
            </button>
          ))}
        </div>
      </section>
      <div className="dashboard-detail-grid">
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <div className="card-heading"><div><span>Traceability timeline</span><h2>Recent activity</h2></div><Button kind="ghost" onClick={() => setTab("history")}>Full log →</Button></div>
          <div className="activity-list">
            {store.activity.slice(0, 6).map((a) => <div className="activity-item" key={a.id}><span className={`activity-dot activity-${a.tag || "system"}`} /><div><b>{a.action}</b><p>{a.detail}</p><small>by {a.user}</small></div><time>{fmtTime(a.time)}</time></div>)}
          </div>
        </Card>
        <Card>
          <div className="card-heading compact"><div><span>Priority queue</span><h2>Needs attention</h2></div></div>
          {lowStock.length === 0 && pendingQc === 0 && pendingDispatch === 0 && <div className="attention-empty"><span>✓</span><b>Operations look healthy</b><small>No urgent inventory, QC or dispatch items.</small></div>}
          {lowStock.map((m) => <div className="attention-row" key={m.id}><span><b>{m.name}</b><small>Below reorder point</small></span><Pill text={`${m.stock} ${m.unit} left`} tone="warn" /></div>)}
          {pendingQc > 0 && <div className="attention-row"><span><b>Quality inspection</b><small>Incoming receipts awaiting QC</small></span><Pill text={`${pendingQc} pending`} tone="warn" /></div>}
          {pendingDispatch > 0 && <div className="attention-row"><span><b>Dispatch queue</b><small>Cartons ready to move</small></span><Pill text={`${pendingDispatch} pending`} tone="blue" /></div>}
        </Card>
      </div>
      <section className="dashboard-section product-showcase">
        <div className="section-heading"><div><span>Product portfolio</span><h2>Makhana flavour range</h2></div><p>Operational product masters remain available in Inventory.</p></div>
        <div className="flavour-grid">
          {["Korean BBQ", "Lemon Sriracha", "Peanut Butter", "Truffle & Parmesan"].map((flavour, index) => (
            <button key={flavour} className={`flavour-card flavour-${index + 1}`} onClick={() => setTab("inventory")}>
              <span className="flavour-orbit"><i /><i /></span><small>Nutrithy Makhana</small><b>{flavour}</b>
              <em>{store.products.filter((p) => p.flavour === flavour).length} SKU variants</em><span className="flavour-link">View products →</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function Inventory({ store, currentUser, onReceiveRaw, onApproveReceipt, onRejectReceipt, onAdjustMaterial, onCreateReceipt, onInspectReceipt, onResolveQuarantine, onProcessRejected, onRequestAddMaterial, onEditMaterial, onRequestAddProduct, onEditProduct, onEditProductLine, onSaveProductLine, onSaveParentProduct, onSaveSku, onToggleMaster, setTab }) {
  const [view, setView] = useState("raw");
  const [qtyById, setQtyById] = useState({});
  const [supplierById, setSupplierById] = useState({});
  const [expandedLots, setExpandedLots] = useState({});
  const [binDraft, setBinDraft] = useState({}); // rack/shelf/bin per pending receipt
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [historyMaterial, setHistoryMaterial] = useState(null);
  const [receivingMaterial, setReceivingMaterial] = useState(null);
  const [inspectingReceipt, setInspectingReceipt] = useState(null);
  const [viewingReceipt, setViewingReceipt] = useState(null);

  const finishedByProduct = sortProducts(store.products).map((p) => {
    const productBatches = store.batches.filter((b) => b.product_id === p.id);
    const produced = productBatches.reduce((a, b) => a + b.qty, 0);
    const awaitingPacking = productBatches.reduce((a, b) => a + b.remaining, 0);
    const batchIds = productBatches.map((b) => b.id);
    const packedNotDispatched = store.cartons.filter((c) => batchIds.includes(c.batch_id) && c.status === "Sealed").reduce((a, c) => a + c.qty, 0);
    const dispatchedQty = store.cartons.filter((c) => batchIds.includes(c.batch_id) && c.status === "Dispatched").reduce((a, c) => a + c.qty, 0);
    return { product: p, produced, awaitingPacking, packedNotDispatched, dispatchedQty };
  });


  function toggleLots(materialId) {
    setExpandedLots((e) => ({ ...e, [materialId]: !e[materialId] }));
  }
  function applicabilitySummary(material) {
    if (material.applicabilityType === "All Product Lines") return "All Product Lines";
    if (material.applicabilityType === "Selected Product Lines") return material.applicableProductLineIds.map((id) => store.productLines.find((l) => l.id === id)?.name).filter(Boolean).join(", ") || "No product lines selected";
    const names = material.applicableSkuIds.map((id) => store.products.find((p) => p.id === id)).filter(Boolean).map((p) => `${p.flavour} ${p.packSize || p.size}`);
    return names.length <= 2 ? names.join(", ") : `${names.length} selected SKUs`;
  }

  return (
    <div className="inventory-page module-page">
      <div className="module-page-title" style={{ fontSize: 24, fontWeight: 800, marginBottom: 16 }}>Inventory</div>

      {/* sub-tab row */}
      <div className="module-tabs-shell" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, borderBottom: `1px solid ${LINE}`, marginBottom: 20 }}>
        <div className="module-tabs" style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
          {[{ key: "raw", label: "Raw Materials" }, { key: "incoming", label: "Incoming Stock" }, { key: "products", label: "Products" }, { key: "finished", label: "Finished Goods" }].map((t) => (
            <button
              type="button"
              className={`module-tab ${view === t.key ? "is-active" : ""}`}
              key={t.key}
              onClick={() => setView(t.key)}
              style={{ padding: "10px 2px", cursor: "pointer", fontSize: 13.5, fontWeight: 600, color: view === t.key ? BLUE : SLATE, border: 0, background: "transparent", borderBottom: view === t.key ? `2px solid ${BLUE}` : "2px solid transparent", whiteSpace: "nowrap" }}
            >
              {t.label}
            </button>
          ))}
        </div>
        {view === "raw" && <Button kind="primary" onClick={onRequestAddMaterial} style={{ marginBottom: 8 }}>+ Add material</Button>}
        {view === "products" && <span />}
      </div>

      {view === "raw" && (
        <>
          {store.pendingReceipts.length > 0 && (
            <Card style={{ marginBottom: 16, border: `1px solid ${AMBER}`, background: "#FDF8F0" }}>
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Incoming — awaiting quality check ({store.pendingReceipts.length})</div>
              <div style={{ fontSize: 12, color: SLATE, marginBottom: 12 }}>
                Deliveries don't count as stock until someone approves them. Approve assigns a rack/shelf/bin and adds the quantity; reject records why and adds nothing.
              </div>
              {store.pendingReceipts.map((r) => {
                const material = store.rawMaterials.find((m) => m.id === r.material_id);
                const line = store.productLines.find((l) => l.id === material?.line_id);
                const isRejecting = rejectingId === r.id;
                return (
                  <div key={r.id} style={{ padding: "11px 0", borderBottom: `1px solid ${LINE}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>
                          <span style={{ color: BLUE }}>{r.grn}</span> · {material?.name} <span style={{ color: SLATE, fontWeight: 400 }}>({line?.name})</span>
                        </div>
                        <div style={{ fontSize: 12, color: SLATE }}>
                          {r.qty} {material?.unit} · {r.supplier || "supplier not given"} · received {fmtTime(r.receivedAt)}
                        </div>
                      </div>
                      {!isRejecting && (
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <input
                            placeholder="rack/shelf/bin (e.g. A2-3)"
                            value={binDraft[r.id] || ""}
                            onChange={(e) => setBinDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                            style={{ ...inputStyle, width: 160 }}
                          />
                          <Button kind="primary" onClick={() => onApproveReceipt(r.id, binDraft[r.id])}>✓ Approve</Button>
                          <Button kind="danger" onClick={() => { setRejectingId(r.id); setRejectReason(""); }}>✕ Reject</Button>
                        </div>
                      )}
                    </div>
                    {isRejecting && (
                      <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
                        <input
                          placeholder="Rejection reason (e.g. moisture damage, wrong grade)…"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          style={{ ...inputStyle, flex: 1 }}
                          autoFocus
                        />
                        <Button kind="danger" disabled={!rejectReason.trim()} onClick={() => { onRejectReceipt(r.id, rejectReason.trim()); setRejectingId(null); }}>
                          Confirm reject
                        </Button>
                        <Button kind="ghost" onClick={() => setRejectingId(null)}>Cancel</Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          )}
          <Card className="inventory-material-card">
          <div style={{ fontSize: 12, color: SLATE, marginBottom: 14 }}>
            Materials can apply to all product lines, selected product lines, or selected SKUs. Stock is derived from warehouse-level balances, and every approved change creates a movement.
          </div>
          {[...store.productLines]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((line) => {
              const lineMaterials = store.rawMaterials.filter((m) => m.line_id === line.id);
              const sharedMaterials = lineMaterials.filter((m) => !m.flavours || m.flavours.length === 0);
              const flavourNames = [...new Set(lineMaterials.flatMap((m) => m.flavours || []))].sort();

              function MaterialRow({ m }) {
                const lots = store.materialLots.filter((l) => l.material_id === m.id);
                const openLots = lots.filter((l) => l.remaining > 0).length;
                const balances = store.inventoryBalances.filter((b) => b.itemType === "Material" && b.itemId === m.id);
                const totals = balances.reduce((a, b) => ({ onHand: a.onHand + b.onHand, reserved: a.reserved + b.reserved, available: a.available + b.available, pendingInspection: a.pendingInspection + (b.pendingInspection||0), quarantined: a.quarantined + b.quarantined, rejected:a.rejected+(b.rejected||0) }), { onHand: 0, reserved: 0, available: 0, pendingInspection:0, quarantined: 0,rejected:0 });
                return (
                  <>
                    <tr className="material-row">
                      <td className="material-identity" data-label="Material" style={{ padding: "10px 10px", borderBottom: `1px solid ${LINE}` }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{m.name}</div>
                        <div style={{ fontSize: 10.5, color: SLATE }}>{m.materialCode} · {m.category} · {m.status}</div>
                        <div style={{ fontSize: 10.5, color: SLATE }}>{applicabilitySummary(m)}</div>
                        {m.tracked && lots.length > 0 && (
                          <button onClick={() => toggleLots(m.id)} style={{ border: "none", background: "none", color: BLUE, fontSize: 11, cursor: "pointer", padding: 0, marginTop: 3, fontFamily: SANS }}>
                            {expandedLots[m.id] ? "▲ Hide lots" : `▾ View lots (${openLots} open)`}
                          </button>
                        )}
                      </td>
                      <td className="material-stock" data-label="Current stock" style={{ padding: "10px 10px", borderBottom: `1px solid ${LINE}` }}>
                        <div className="stock-total">{totals.onHand} <small>{m.unit}</small></div>
                        <div className="stock-breakdown">
                          {[["Available", totals.available], ["Reserved", totals.reserved], ["Pending", totals.pendingInspection], ["Quarantine", totals.quarantined], ["Rejected", totals.rejected]].map(([label, value]) => <span key={label}><small>{label}</small><b>{value}</b></span>)}
                        </div>
                      </td>
                      <td className="material-reorder" data-label="Reorder point" style={{ padding: "10px 10px", borderBottom: `1px solid ${LINE}` }}>{m.reorderAt} {m.unit}</td>
                      <td className="material-status" data-label="Status" style={{ padding: "10px 10px", borderBottom: `1px solid ${LINE}` }}>
                        {m.stock < m.reorderAt ? <Pill text="Low" tone="warn" /> : <Pill text="Healthy" tone="good" />}
                      </td>
                      <td className="material-tracking" data-label="Tracking" style={{ padding: "10px 10px", borderBottom: `1px solid ${LINE}` }}>
                        {m.tracked ? <Pill text="Lot tracked" tone="blue" /> : <Pill text="Not tracked" tone="default" />}
                      </td>
                      <td className="material-actions" data-label="Actions" style={{ padding: "10px 10px", borderBottom: `1px solid ${LINE}` }}>
                        <div className="material-action-bar" style={{ display: "flex", gap: 6 }}>
                          <Button kind="primary" onClick={() => setReceivingMaterial(m)}>Receive Stock</Button>
                          <div className="material-secondary-actions">
                            <Button kind="ghost" onClick={() => setView("incoming")}>Receipts</Button>
                            <Button kind="ghost" onClick={() => setHistoryMaterial(m)}>History</Button>
                            <Button kind="ghost" onClick={() => { const amount = Number(window.prompt("Adjustment quantity")); const direction = window.prompt("Type IN to increase or OUT to decrease", "OUT")?.toUpperCase(); const reason = window.prompt("Reason for adjustment"); if (amount > 0 && ["IN", "OUT"].includes(direction) && reason) onAdjustMaterial(m.id, amount, direction, reason); }}>Adjust</Button>
                            <Button kind="ghost" onClick={() => onEditMaterial(m)}>Edit</Button>
                          </div>
                        </div>
                      </td>
                    </tr>
                    {m.tracked && expandedLots[m.id] && (() => {
                      const lots2 = store.materialLots.filter((l) => l.material_id === m.id).sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1));
                      return (
                        <tr>
                          <td colSpan={6} style={{ padding: "0 10px 14px", background: "#F8F9FB" }}>
                            <Table
                              cols={["Lot", "Received", "Supplier", "Bin", "Received qty", "Remaining"]}
                              rows={lots2.map((l) => [
                                <b key={l.id}>{l.code}</b>, fmtDate(l.receivedAt), l.supplier, l.bin || "—",
                                `${fmtQty(m.unit, l.qty)} ${m.unit}`,
                                l.remaining > 0 ? <b key={l.id + "r"}>{fmtQty(m.unit, l.remaining)} {m.unit}</b> : <span key={l.id + "r"} style={{ color: SLATE }}>0 {m.unit} · used up</span>,
                              ])}
                            />
                          </td>
                        </tr>
                      );
                    })()}
                  </>
                );
              }

              return (
                <div key={line.id} className="material-line-section" style={{ marginBottom: 24 }}>
                  <div className="material-line-heading" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: `2px solid ${NAVY}`, marginBottom: 10 }}>
                    <span style={{ fontSize: 14, fontWeight: 800 }}>{line.name}</span>
                    <span style={{ fontSize: 11, color: SLATE }}>{lineMaterials.length} material{lineMaterials.length === 1 ? "" : "s"}</span>
                  </div>
                  {lineMaterials.length === 0 && (
                    <div style={{ fontSize: 12.5, color: SLATE, padding: "12px 0" }}>
                      No materials yet for this line — add them with "+ Add material".
                    </div>
                  )}

                  {/* Shared materials first */}
                  {sharedMaterials.length > 0 && (
                    <div style={{ marginBottom: 16 }}>
                      <div className="material-scope-label" style={{ fontSize: 11, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>
                        <Pill text="Used in all flavours" tone="default" />
                      </div>
                      <div className="material-table-wrap" style={{ border: `1px solid ${LINE}`, borderRadius: 6 }}>
                        <table className="material-table" style={{ width: "100%", minWidth: 620, borderCollapse: "collapse", fontSize: 13, fontFamily: SANS }}>
                          <thead>
                            <tr>{["Material", "Stock", "Reorder point", "Status", "Tracking", "Receive stock"].map((c) => (
                              <th key={c} style={{ textAlign: "left", padding: "9px 10px", color: SLATE, fontSize: 10.5, fontWeight: 600, borderBottom: `1px solid ${LINE}`, background: "#FAFBFC" }}>{c}</th>
                            ))}</tr>
                          </thead>
                          <tbody>
                            {sharedMaterials.map((m) => <MaterialRow key={m.id} m={m} />)}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Per-flavour material groups */}
                  {flavourNames.map((flav) => {
                    const flavMaterials = lineMaterials.filter((m) => m.flavours?.includes(flav));
                    if (flavMaterials.length === 0) return null;
                    return (
                      <div key={flav} style={{ marginBottom: 14 }}>
                        <div className="material-scope-label" style={{ fontSize: 11, fontWeight: 700, color: BLUE_DARK, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>
                          <Pill text={flav} tone="blue" />
                          <span style={{ color: SLATE, fontSize: 10.5, fontWeight: 400 }}>— specific to this flavour only</span>
                        </div>
                        <div className="material-table-wrap" style={{ border: `1px solid ${LINE}`, borderRadius: 6 }}>
                          <table className="material-table" style={{ width: "100%", minWidth: 620, borderCollapse: "collapse", fontSize: 13, fontFamily: SANS }}>
                            <thead>
                              <tr>{["Material", "Stock", "Reorder point", "Status", "Tracking", "Receive stock"].map((c) => (
                                <th key={c} style={{ textAlign: "left", padding: "9px 10px", color: SLATE, fontSize: 10.5, fontWeight: 600, borderBottom: `1px solid ${LINE}`, background: "#FAFBFC" }}>{c}</th>
                              ))}</tr>
                            </thead>
                            <tbody>
                              {flavMaterials.map((m) => <MaterialRow key={m.id} m={m} />)}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}

          <div style={{ fontSize: 11, color: SLATE, marginTop: 4 }}>
            Lot-tracked materials record every delivery separately. When a batch is produced, TraceNut logs exactly which lot(s) it drew from — so a supplier issue can be traced straight to the finished-good lots it touched.
          </div>
        </Card>
        </>
      )}

      {view === "products" && (
        <ProductMasterPanel store={store} onSaveLine={onSaveProductLine} onSaveProduct={onSaveParentProduct} onSaveSku={onSaveSku} onToggleLine={(id)=>onToggleMaster("line",id)} onToggleProduct={(id)=>onToggleMaster("product",id)} onToggleSku={(id)=>onToggleMaster("sku",id)} ui={{Card,Button,Modal,Field,inputStyle,colors:{SLATE,LINE,RED}}}/>
      )}

      {view === "incoming" && <IncomingStockPanel receipts={store.stockReceipts} warehouses={store.warehouses} materials={store.rawMaterials} onInspect={setInspectingReceipt} onView={setViewingReceipt} onHistory={(r)=>setHistoryMaterial(store.rawMaterials.find(m=>m.id===r.materialId))} ui={{Card,Button,inputStyle,colors:{SLATE,LINE}}}/>} 

      {view === "finished" && <FinishedGoodsPanel store={store} ui={{Card,Button,Modal,inputStyle,colors:{SLATE,LINE}}}/>} 
      {false && view === "finished" && (
        <Card>
          <div style={{ fontSize: 12, color: SLATE, marginBottom: 14 }}>
            Follows the same journey as the Flow Ledger: produced, then waiting to be packed, then packed and ready, then out the door — grouped per product line.
          </div>
          {groupByLine(store.productLines, store.products).map(({ line, flavourGroups }) => {
            const lineRows = flavourGroups.flatMap((g) => g.sizes).map((p) => finishedByProduct.find((f) => f.product.id === p.id)).filter(Boolean);
            if (lineRows.length === 0) return null;
            return (
              <div key={line.id} style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, padding: "6px 0", borderBottom: `2px solid ${NAVY}`, marginBottom: 2 }}>{line.name}</div>
                <Table
                  cols={["Flavour", "Size", "Produced", "Awaiting packing", "Packed (not dispatched)", "Dispatched"]}
                  rows={lineRows.map((f, i) => {
                    const firstOfFlavour = i === 0 || lineRows[i - 1].product.flavour !== f.product.flavour;
                    return [
                      firstOfFlavour ? <b key={f.product.id + "f"}>{f.product.flavour}</b> : <span key={f.product.id + "f"} style={{ color: "#c3cad6" }}>&nbsp;·</span>,
                      f.product.size,
                      f.produced,
                      <b key={f.product.id + "a"}>{f.awaitingPacking}</b>,
                      f.packedNotDispatched,
                      f.dispatchedQty,
                    ];
                  })}
                />
              </div>
            );
          })}
        </Card>
      )}
      {historyMaterial && <StockMovementHistory material={historyMaterial} movements={store.stockMovements.filter((m) => m.itemType === "Material" && m.itemId === historyMaterial.id)} onClose={() => setHistoryMaterial(null)} ui={{ Modal, colors: { SLATE, LINE } }} />}
      {receivingMaterial&&<ReceiveStockForm material={receivingMaterial} warehouses={store.warehouses} lots={store.materialLots} user={currentUser} onSave={onCreateReceipt} onClose={()=>setReceivingMaterial(null)} setTab={setTab} ui={{Modal,Button,Field,inputStyle,colors:{RED,SLATE}}}/>} 
      {inspectingReceipt&&<QualityInspectionForm receipt={inspectingReceipt} user={currentUser} onSave={(v)=>onInspectReceipt(inspectingReceipt.id,v)} onClose={()=>setInspectingReceipt(null)} ui={{Modal,Button,Field,inputStyle,colors:{RED}}}/>} 
      {viewingReceipt&&<ReceiptDetails receipt={store.stockReceipts.find(r=>r.id===viewingReceipt.id)||viewingReceipt} movements={store.stockMovements.filter(m=>m.metadata?.receiptId===viewingReceipt.id)} onClose={()=>setViewingReceipt(null)} onQuarantine={(r,action)=>{const qty=Number(window.prompt(`Quantity to ${action}`));const reason=window.prompt("Reason");if(qty>0&&reason)onResolveQuarantine(r.id,action,qty,reason);}} onRejectDisposition={(r,action)=>{const qty=Number(window.prompt(`Quantity to ${action}`));const reason=window.prompt("Reason");if(qty>0&&reason)onProcessRejected(r.id,action,qty,{reason,date:new Date().toISOString().slice(0,10)});}} ui={{Modal,Button,colors:{SLATE,LINE}}}/>} 
    </div>
  );
}

/* ============================================================
   RECIPE EDITOR — shown inline in Production when the selected
   product's line + size has no recipe yet. Only offers materials
   belonging to that product line, keeping lines fully separate.
   ============================================================ */
/* ============================================================
   BATCH MATERIAL CHECKLIST — shows on every batch card.
   All recipe materials listed, grouped by stage. Each row
   shows whether that stage has been completed (ticked green),
   is the current stage (highlighted, pending), or hasn't
   been reached yet (locked grey). This gives anyone looking
   at a batch an instant answer: what's been consumed, what's
   next, and what's still locked.
   ============================================================ */
function BatchMaterialChecklist({ batch, recipe, rawMaterials }) {
  if (!recipe || !recipe.items?.length) return null;

  const stageOrder = ["Filled", "Packed", "Sealed"];
  const currentIdx = stageOrder.indexOf(batch.stage);

  // Status of each stage relative to current batch stage:
  // "done"    — this stage has passed, materials already deducted
  // "current" — this is the live stage (or the one just completed)
  // "locked"  — stage hasn't been reached yet
  function stageStatus(stage) {
    const si = stageOrder.indexOf(stage);
    if (si < currentIdx) return "done";
    if (si === currentIdx) return "current";
    return "locked";
  }

  const stageColors = {
    done:    { bg: "#E9F7EF", border: GREEN,   label: GREEN,   tick: GREEN,   rowBg: "#F4FBF7" },
    current: { bg: "#EFF3FE", border: BLUE,    label: BLUE,    tick: BLUE,    rowBg: "#F7F9FF" },
    locked:  { bg: "#F5F5F7", border: LINE,    label: SLATE,   tick: "#ccc",  rowBg: "#FAFAFA" },
  };

  const stageIcons = { done: "✓", current: "▶", locked: "…" };
  const stageVerbs = {
    Filled:  { done: "Deducted at creation",      current: "Deducted when batch was created", locked: "Will deduct at batch creation" },
    Packed:  { done: "Deducted at Packed stage",   current: "Deducted when marked Packed",     locked: "Will deduct when marked Packed" },
    Sealed:  { done: "Deducted at Sealed stage",   current: "Deducted when marked Sealed",     locked: "Will deduct when marked Sealed" },
  };

  return (
    <div style={{ marginBottom: 12, border: `1px solid ${LINE}`, borderRadius: 8, overflow: "hidden" }}>
      <div style={{ padding: "7px 12px", background: NAVY, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 10.5, fontWeight: 700, color: "#8b98ae", textTransform: "uppercase", letterSpacing: 0.6 }}>
          Materials checklist — {batch.qty} units
        </span>
        <span style={{ fontSize: 10.5, color: "#8b98ae" }}>
          {stageOrder.slice(0, currentIdx + 1).length} of {stageOrder.length} stages consumed
        </span>
      </div>

      {stageOrder.map((stage) => {
        const items = recipe.items.filter((it) => it.stage === stage);
        if (items.length === 0) return null;
        const status = stageStatus(stage);
        const c = stageColors[status];

        return (
          <div key={stage}>
            {/* Stage header row */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 12px", background: c.bg, borderTop: `1px solid ${c.border}22` }}>
              <div style={{
                width: 20, height: 20, borderRadius: "50%",
                background: status === "done" ? GREEN : status === "current" ? BLUE : "#e4e6ea",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 10, fontWeight: 800, color: "#fff", flexShrink: 0,
              }}>
                {stageIcons[status]}
              </div>
              <div>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: c.label }}>{stage} stage</span>
                <span style={{ fontSize: 10.5, color: SLATE, marginLeft: 6 }}>— {stageVerbs[stage][status]}</span>
              </div>
            </div>

            {/* Material rows */}
            {items.map((it) => {
              const material = rawMaterials.find((m) => m.id === it.material_id);
              const needed = it.qtyPerUnit * batch.qty;
              const isDone = status === "done";
              const isCurrent = status === "current";
              const isLocked = status === "locked";

              return (
                <div
                  key={it.material_id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 12px 8px 38px",
                    borderTop: `1px solid ${LINE}`,
                    background: c.rowBg,
                    opacity: isLocked ? 0.55 : 1,
                  }}
                >
                  {/* Tick / pending / lock */}
                  <div style={{
                    width: 18, height: 18, borderRadius: "50%", flexShrink: 0,
                    background: isDone ? GREEN : isCurrent ? "#fff" : "#e4e6ea",
                    border: isDone ? `none` : isCurrent ? `2px solid ${BLUE}` : `2px dashed #ccc`,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 10, fontWeight: 800, color: isDone ? "#fff" : BLUE,
                  }}>
                    {isDone ? "✓" : isCurrent ? "·" : ""}
                  </div>

                  {/* Material name + qty */}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: isDone ? 600 : 500, color: isDone ? GREEN : isCurrent ? INK : SLATE, textDecoration: isDone ? "none" : "none" }}>
                      {material?.name || "Unknown material"}
                    </div>
                    <div style={{ fontSize: 11, color: SLATE }}>
                      {fmtQty(material?.unit, needed)} {material?.unit} per batch
                    </div>
                  </div>

                  {/* Status pill */}
                  {isDone && <Pill text="✓ Used" tone="good" />}
                  {isCurrent && <Pill text="Pending" tone="warn" />}
                  {isLocked && <Pill text="Locked" tone="default" />}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/* ============================================================
   PRODUCTS CATALOG — fully inline-editable. Every field (line
   name, flavour name, pack size, lot code) has a pencil icon
   that turns it into an input in place. Save with Enter or the
   ✓ button; cancel with Escape or ✕. All edits log to
   Accountability automatically.
   ============================================================ */
function ProductsCatalog({ store, onEditProduct, onEditProductLine, onRequestAddProduct }) {
  const isMobile = useIsMobile();
  const [editing, setEditing] = useState(null); // { type, id, field, value }

  function startEdit(type, id, field, current) {
    setEditing({ type, id, field, value: current });
  }
  function cancelEdit() { setEditing(null); }
  function saveEdit() {
    if (!editing || !editing.value.trim()) return;
    if (editing.type === "product") {
      onEditProduct(editing.id, { [editing.field]: editing.value.trim() });
    } else if (editing.type === "line") {
      onEditProductLine(editing.id, editing.value.trim());
    }
    setEditing(null);
  }

  function EditableCell({ type, id, field, value, style = {}, inputWidth = 160 }) {
    const isThis = editing?.type === type && editing?.id === id && editing?.field === field;
    if (isThis) {
      return (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <input
            autoFocus
            value={editing.value}
            onChange={(e) => setEditing((ed) => ({ ...ed, value: e.target.value }))}
            onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") cancelEdit(); }}
            style={{ ...inputStyle, width: inputWidth, padding: "3px 8px", fontSize: 13, display: "inline-block" }}
          />
          <button onClick={saveEdit} style={{ border: "none", background: "none", color: GREEN, cursor: "pointer", fontSize: 15, lineHeight: 1, fontWeight: 700 }}>✓</button>
          <button onClick={cancelEdit} style={{ border: "none", background: "none", color: SLATE, cursor: "pointer", fontSize: 13, lineHeight: 1 }}>✕</button>
        </span>
      );
    }
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, ...style }}>
        <span>{value}</span>
        <button
          onClick={() => startEdit(type, id, field, value)}
          title={`Edit ${field}`}
          style={{ border: "none", background: "none", color: SLATE, cursor: "pointer", fontSize: 11, opacity: 0.5, padding: "1px 3px", lineHeight: 1 }}
        >✎</button>
      </span>
    );
  }

  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
        <div style={{ fontSize: 12, color: SLATE, maxWidth: 560 }}>
          The full catalog — every product line, flavour, and pack size. Click the <span style={{ fontWeight: 700 }}>✎ pencil</span> next to any field to edit it in place. Press Enter or ✓ to save, Escape or ✕ to cancel. All edits are logged in Accountability.
        </div>
        <Button kind="primary" onClick={onRequestAddProduct}>+ Add product</Button>
      </div>

      {groupByLine(store.productLines, store.products).map(({ line, flavourGroups }) => (
        <div key={line.id} style={{ marginBottom: 28 }}>

          {/* Product line header — editable name */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: NAVY, borderRadius: 8, marginBottom: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 10, color: "#8b98ae", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 2 }}>Product line</div>
              <EditableCell
                type="line" id={line.id} field="name" value={line.name}
                style={{ fontSize: 15, fontWeight: 800, color: "#fff" }}
                inputWidth={200}
              />
            </div>
            <span style={{ fontSize: 11, color: "#9aa7bc" }}>
              {flavourGroups.length} flavour{flavourGroups.length === 1 ? "" : "s"} · {flavourGroups.reduce((a, g) => a + g.sizes.length, 0)} products
            </span>
          </div>

          {flavourGroups.length === 0 && (
            <div style={{ fontSize: 12.5, color: SLATE, padding: "8px 14px" }}>No flavours yet — click "+ Add product" above.</div>
          )}

          {flavourGroups.map((g) => (
            <div key={g.flavour} style={{ marginBottom: 14, marginLeft: 12, border: `1px solid ${LINE}`, borderRadius: 7, overflow: "hidden" }}>

              {/* Flavour header row */}
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px", background: "#F7F8FA", borderBottom: `1px solid ${LINE}` }}>
                <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ fontSize: 10, color: SLATE, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4 }}>Flavour</div>
                  {/* All products in this flavour share the same flavour name, so editing one updates the label shown here */}
                  <EditableCell
                    type="product" id={g.sizes[0]?.id} field="flavour" value={g.flavour}
                    style={{ fontSize: 13.5, fontWeight: 700, color: INK }}
                    inputWidth={200}
                  />
                  {g.sizes.length > 1 && (
                    <span style={{ fontSize: 10.5, color: SLATE }}>
                      (editing the flavour name only updates this size — edit each size row separately if all need changing)
                    </span>
                  )}
                </div>
                <span style={{ fontSize: 11, color: SLATE }}>{g.sizes.length} size{g.sizes.length === 1 ? "" : "s"}</span>
              </div>

              {/* Size rows */}
              {g.sizes.map((p, i) => {
                const batchCount = store.batches.filter((b) => b.product_id === p.id).length;
                return (
                  <div key={p.id} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1.4fr 1fr auto", gap: 0, alignItems: "center", borderBottom: i < g.sizes.length - 1 ? `1px solid ${LINE}` : "none", background: "#fff" }}>

                    {/* Pack size */}
                    <div style={{ padding: "10px 14px", borderRight: isMobile ? "none" : `1px solid ${LINE}`, borderBottom: isMobile ? `1px solid ${LINE}` : "none" }}>
                      <div style={{ fontSize: 9.5, color: SLATE, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>Pack size</div>
                      <EditableCell type="product" id={p.id} field="size" value={p.size} inputWidth={100} />
                    </div>

                    {/* Lot code */}
                    <div style={{ padding: "10px 14px", borderRight: isMobile ? "none" : `1px solid ${LINE}`, borderBottom: isMobile ? `1px solid ${LINE}` : "none" }}>
                      <div style={{ fontSize: 9.5, color: SLATE, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>Lot code prefix</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <EditableCell type="product" id={p.id} field="lotCodePrefix" value={p.lotCodePrefix || p.code || ""} inputWidth={80} />
                        <span style={{ fontSize: 10, color: SLATE }}>→ batches: {p.lotCodePrefix || p.code}-001, {p.lotCodePrefix || p.code}-002…</span>
                      </div>
                    </div>

                    {/* Official retail unit barcode */}
                    <div style={{ padding: "10px 14px", borderRight: isMobile ? "none" : `1px solid ${LINE}`, borderBottom: isMobile ? `1px solid ${LINE}` : "none" }}>
                      <div style={{ fontSize: 9.5, color: SLATE, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>Retail Barcode (EAN-13)</div>
                      <EditableCell type="product" id={p.id} field="retailBarcode" value={p.retailBarcode || "Not registered"} inputWidth={150} />
                    </div>

                    {/* Flavour name (per size, for when they differ) */}
                    <div style={{ padding: "10px 14px", borderRight: isMobile ? "none" : `1px solid ${LINE}`, borderBottom: isMobile ? `1px solid ${LINE}` : "none" }}>
                      <div style={{ fontSize: 9.5, color: SLATE, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>Flavour name</div>
                      <EditableCell type="product" id={p.id} field="flavour" value={p.flavour} inputWidth={160} />
                    </div>

                    {/* Batch count */}
                    <div style={{ padding: "10px 14px", textAlign: isMobile ? "left" : "right" }}>
                      <div style={{ fontSize: 9.5, color: SLATE, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>Batches</div>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{batchCount}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ))}
    </Card>
  );
}

function RecipeEditor({ line, flavour, size, lineMaterials, onSave }) {
  const [rows, setRows] = useState([]); // [{ material_id, qtyPerUnit, stage }]

  function addRow() {
    const firstUnused = lineMaterials.find((m) => !rows.some((r) => r.material_id === m.id));
    if (!firstUnused) return;
    setRows((r) => [...r, { material_id: firstUnused.id, qtyPerUnit: 1, stage: "Filled" }]);
  }
  function updateRow(i, patchObj) {
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, ...patchObj } : row)));
  }
  function removeRow(i) {
    setRows((r) => r.filter((_, idx) => idx !== i));
  }

  const valid = rows.length > 0 && rows.every((r) => r.material_id && Number(r.qtyPerUnit) > 0 && r.stage);
  const usedIds = rows.map((r) => r.material_id);

  return (
    <div style={{ border: `1px dashed ${AMBER}`, borderRadius: 6, padding: 12, background: "#FDF8F0" }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>No recipe yet for {line?.name} · {flavour} · {size}</div>
      <div style={{ fontSize: 11.5, color: SLATE, marginBottom: 10 }}>
        For each ingredient, set how much is used per unit AND at which production stage it gets deducted from stock — so inventory moves in real time as physical work happens.
        {lineMaterials.length === 0 && ` ${line?.name} has no materials yet — add them first via "+ Create → Raw material".`}
      </div>
      {rows.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 76px 30px 110px 24px", gap: 6, marginBottom: 4, minWidth: 480 }}>
            {["Material", "Qty/unit", "Unit", "Deduct at stage", ""].map((h) => (
              <div key={h} style={{ fontSize: 10, color: SLATE, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{h}</div>
            ))}
          </div>
          {rows.map((row, i) => {
            const material = lineMaterials.find((m) => m.id === row.material_id);
            return (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 76px 30px 110px 24px", gap: 6, alignItems: "center", marginBottom: 6, minWidth: 480 }}>
                <select
                  value={row.material_id}
                  onChange={(e) => updateRow(i, { material_id: e.target.value })}
                  style={{ ...inputStyle }}
                >
                  {lineMaterials
                    .filter((m) => m.id === row.material_id || !usedIds.includes(m.id))
                    .map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <input
                  type="number" min={0} step="any"
                  value={row.qtyPerUnit}
                  onChange={(e) => updateRow(i, { qtyPerUnit: Number(e.target.value) })}
                  style={{ ...inputStyle }}
                  title="Quantity per unit produced"
                />
                <span style={{ fontSize: 11, color: SLATE }}>{material?.unit}</span>
                <select
                  value={row.stage}
                  onChange={(e) => updateRow(i, { stage: e.target.value })}
                  style={{ ...inputStyle, fontSize: 12 }}
                >
                  <option value="Filled">Filled</option>
                  <option value="Packed">Packed</option>
                  <option value="Sealed">Sealed</option>
                </select>
                <button onClick={() => removeRow(i)} style={{ border: "none", background: "none", color: RED, cursor: "pointer", fontSize: 14 }}>✕</button>
              </div>
            );
          })}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <Button kind="ghost" disabled={rows.length >= lineMaterials.length || lineMaterials.length === 0} onClick={addRow}>+ Add ingredient</Button>
        <Button kind="primary" disabled={!valid} onClick={() => onSave(rows.map((r) => ({ material_id: r.material_id, qtyPerUnit: Number(r.qtyPerUnit), stage: r.stage })))}>
          Save recipe
        </Button>
      </div>
      <div style={{ fontSize: 10.5, color: SLATE, marginTop: 8 }}>
        Saved for {line?.name} · {size} — this flavour only. Other flavours at this size keep their own separate recipe. "Filled" deducts at batch creation; "Packed" and "Sealed" deduct automatically when the batch advances to that stage.
      </div>
    </div>
  );
}

/* ============================================================
   PRODUCTION — Katana MO-style create form (deadline, planned
   qty, ingredients-with-availability), plus the labeled stepper
   for advancing a batch, plus an optional actual-qty record.
   ============================================================ */
function Production({ store, onCreateBatch, onAdvanceBatch, onConfirmActual, onSaveRecipe, onCompleteInspection, onCompleteRework, onRegisterExistingStock }) {
  const isMobile = useIsMobile();
  // 3-level cascade state
  const allLines = store.productLines.filter((l) => l.status === "Active").sort((a, b) => a.name.localeCompare(b.name));
  const [lineId, setLineId] = useState(allLines[0]?.id || "");
  const [flavour, setFlavour] = useState("");
  const [productId, setProductId] = useState("");

  // Derived options for each level
  const lineProducts = store.products.filter((p) => p.line_id === lineId && p.status === "Active" && store.productMasters.find((x) => x.id === p.productId)?.status !== "Inactive");
  const flavoursForLine = [...new Set(lineProducts.map((p) => p.flavour))].sort();
  const sizesForFlavour = lineProducts.filter((p) => p.flavour === flavour).sort((a, b) => a.size.localeCompare(b.size));

  // Auto-select first flavour when line changes
  React.useEffect(() => {
    const firstFlavour = flavoursForLine[0] || "";
    setFlavour(firstFlavour);
    const firstProduct = lineProducts.find((p) => p.flavour === firstFlavour);
    setProductId(firstProduct?.id || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineId]);

  // Keep productId in sync with the current flavour — re-runs whenever the
  // flavour changes OR the underlying product list changes (e.g. a new size
  // was just added for this flavour, or the previously-selected product was
  // edited/removed), so the form never silently points at a stale product.
  React.useEffect(() => {
    const stillValid = productId && lineProducts.some((p) => p.id === productId && p.flavour === flavour);
    if (stillValid) return;
    const firstProduct = lineProducts.find((p) => p.flavour === flavour);
    setProductId(firstProduct?.id || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flavour, lineProducts]);

  const [qty, setQty] = useState(100);
  const [deadline, setDeadline] = useState("");
  const [existingQty, setExistingQty] = useState(100);
  const [existingNote, setExistingNote] = useState("");
  const [existingBarcode, setExistingBarcode] = useState("");
  const [showExistingScanner, setShowExistingScanner] = useState(false);
  const [batchMode, setBatchMode] = useState("manufacture"); // "manufacture" | "existing"
  const [finishedGoodsWarehouseId,setFinishedGoodsWarehouseId]=useState(store.warehouses.find(w=>w.status==="ACTIVE")?.id||"");
  const [actualDraft, setActualDraft] = useState({});
  const [inspectDraft, setInspectDraft] = useState({});
  const [labelOpen, setLabelOpen] = useState({}); // batch id → whether its barcode label is shown
  const [reworkDraft, setReworkDraft] = useState({});
  const [recipeOpen,setRecipeOpen]=useState(false);
  const [batchSearch,setBatchSearch]=useState("");
  const [batchStatusFilter,setBatchStatusFilter]=useState("");
  const [batchLineFilter,setBatchLineFilter]=useState("");
  const [createSubmitting,setCreateSubmitting]=useState(false);
  const [processingBatches,setProcessingBatches]=useState({});
  const [processingInspections,setProcessingInspections]=useState({});
  const [productionMessage,setProductionMessage]=useState("");
  const createSubmissionRef=useRef(false);
  const stageSubmissionRef=useRef(new Set());
  const inspectionSubmissionRef=useRef(new Set());
  const stageOrder = ["Filled", "Packed", "Sealed"];
  const stageMeaning = {
    Filled: "The product has been weighed and filled — this just happened when the batch was created.",
    Packed: "Filled packets have been packed into their box or foil.",
    Sealed: "Fully packed and sealed — ready to be put into a shipping carton.",
  };
  const selectedProduct = store.products.find((p) => p.id === productId);
  const selectedLine = store.productLines.find((l) => l.id === lineId);
  const recipe = recipeFor(store.recipes, selectedProduct);

  function availabilityFor(materialId, needed) {
    const material = store.rawMaterials.find((m) => m.id === materialId);
    if (!material) return { ok: false, have: 0, unit: "", name: "?" };
    let have = material.stock;
    if (material.tracked) {
      have = store.materialLots.filter((l) => l.material_id === material.id).reduce((a, l) => a + l.remaining, 0);
    }
    return { ok: have >= needed, have, unit: material.unit, name: material.name };
  }
  const recipeAvailability=(recipe?.items||[]).map(it=>{const needed=it.qtyPerUnit*(qty||0);return{...it,needed,av:availabilityFor(it.material_id,needed)};});
  const batchCounts={total:store.batches.length,inProgress:store.batches.filter(b=>b.stage!=="Sealed").length,awaiting:store.batches.filter(b=>b.stage==="Sealed"&&!b.inspected).length,completed:store.batches.filter(b=>b.inspected).length};
  const visibleBatches=store.batches.filter(b=>{const p=store.products.find(x=>x.id===b.product_id),line=store.productLines.find(x=>x.id===p?.line_id),text=[b.code,p?.productName,p?.flavour,p?.skuCode].join(" ").toLowerCase(),label=b.inspected?"Approved":b.stage==="Sealed"?"Awaiting Inspection":b.stage;return text.includes(batchSearch.toLowerCase())&&(!batchStatusFilter||label===batchStatusFilter)&&(!batchLineFilter||line?.id===batchLineFilter);});

  function submitBatchCreation() {
    if (createSubmissionRef.current) { setProductionMessage("This batch submission is already being processed."); return; }
    createSubmissionRef.current=true;setCreateSubmitting(true);setProductionMessage("");
    const result=onCreateBatch(productId,qty,deadline);
    if(result?.error){setProductionMessage(result.error);createSubmissionRef.current=false;setCreateSubmitting(false);return;}
    setDeadline("");
    window.setTimeout(()=>{createSubmissionRef.current=false;setCreateSubmitting(false);},300);
  }

  function submitStageAction(batch) {
    if(stageSubmissionRef.current.has(batch.id)){setProductionMessage("This stage action is already being processed.");return;}
    stageSubmissionRef.current.add(batch.id);setProcessingBatches(x=>({...x,[batch.id]:true}));setProductionMessage("");
    const result=onAdvanceBatch(batch.id,batch.stage);
    if(result?.error)setProductionMessage(result.error);
    window.setTimeout(()=>{stageSubmissionRef.current.delete(batch.id);setProcessingBatches(x=>({...x,[batch.id]:false}));},300);
  }

  function submitInspection(batch,lossItems,reworkItems) {
    if(inspectionSubmissionRef.current.has(batch.id)){setProductionMessage("This inspection is already being processed.");return;}
    inspectionSubmissionRef.current.add(batch.id);setProcessingInspections(x=>({...x,[batch.id]:true}));setProductionMessage("");
    const result=onCompleteInspection(batch.id,lossItems,reworkItems,finishedGoodsWarehouseId);
    if(result?.error)setProductionMessage(result.error);
    window.setTimeout(()=>{inspectionSubmissionRef.current.delete(batch.id);setProcessingInspections(x=>({...x,[batch.id]:false}));},300);
  }

  return (
    <div className="production-page module-page">
      <div className="module-page-title" style={{ fontSize: 24, fontWeight: 800, marginBottom: 4 }}>Production</div>
      <div className="module-page-description" style={{ fontSize: 13, color: SLATE, marginBottom: 4 }}>Create, monitor, inspect, and complete manufacturing batches.</div>
      <div className="module-page-helper" style={{fontSize:11.5,color:SLATE,marginBottom:20}}>Track every batch from material issue to finished-goods approval.</div>
      <div className="production-layout" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(420px, 42%) minmax(0, 58%)", gap: 20, maxWidth:1440, margin:"0 auto" }}>
        <Card className="production-form-card">
          <div className="production-mode-tabs" role="tablist" aria-label="Production mode" style={{ display: "grid",gridTemplateColumns:"1fr 1fr", border: `1px solid ${LINE}`, borderRadius: 8, overflow: "hidden",marginBottom:10 }}>
              <button
                onClick={() => setBatchMode("manufacture")}
                role="tab" aria-selected={batchMode === "manufacture"} style={{ padding: "10px 12px", fontSize: 12, fontWeight: 700, fontFamily: SANS, border: "none", cursor: "pointer", background: batchMode === "manufacture" ? BLUE : "#fff", color: batchMode === "manufacture" ? "#fff" : SLATE }}
              >
                Manufacture New
              </button>
              <button
                onClick={() => setBatchMode("existing")}
                role="tab" aria-selected={batchMode === "existing"} style={{ padding: "10px 12px", fontSize: 12, fontWeight: 700, fontFamily: SANS, border: "none", cursor: "pointer", background: batchMode === "existing" ? BLUE : "#fff", color: batchMode === "existing" ? "#fff" : SLATE, borderLeft: `1px solid ${LINE}` }}
              >
                Register existing stock
              </button>
          </div>
          <div style={{fontSize:11.5,color:SLATE,marginBottom:18}}>{batchMode==="manufacture"?"Create a production batch using the configured recipe and available materials.":"Record finished stock produced before TraceNut or outside the system."}</div>
          {batchMode === "existing" && (
            <div style={{ fontSize: 11.5, color: SLATE, marginBottom: 14, background: "#EFF3FE", padding: "8px 10px", borderRadius: 5, border: `1px solid ${BLUE}22`, lineHeight: 1.5 }}>
              Scan the barcode if the existing stock already has one. Otherwise, select the product manually.
            </div>
          )}

          {batchMode === "existing" && (
            <div style={{ marginBottom: 16, paddingBottom: 16, borderBottom: `1px solid ${LINE}` }}>
              <div style={{fontSize:10.5,fontWeight:800,color:SLATE,letterSpacing:.6,marginBottom:8}}>STOCK LOCATION</div>
              <Field label="Finished Goods Warehouse"><select value={finishedGoodsWarehouseId} onChange={e=>setFinishedGoodsWarehouseId(e.target.value)} style={inputStyle}><option value="">Select active warehouse…</option>{store.warehouses.filter(w=>w.status==="ACTIVE").map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field><Button
                kind="primary"
                onClick={() => setShowExistingScanner(true)}
                style={{ width: "100%", marginBottom: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
              >
                Scan Existing Barcode
              </Button>
              <Field label="Manual Barcode Entry">
                <input
                  value={existingBarcode}
                  onChange={(e) => setExistingBarcode(e.target.value.replace(/\D/g, "").slice(0, 13))}
                  placeholder="e.g. 8908030723031"
                  inputMode="numeric"
                  style={{ ...inputStyle, fontFamily: "monospace", fontSize: 14, letterSpacing: 0.5 }}
                />
              </Field>
              <div style={{fontSize:10.5,color:SLATE,marginTop:-6}}>Barcode is optional.</div>
              {existingBarcode && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#E9F7EF", border: `1px solid ${GREEN}44`, borderRadius: 7, padding: "8px 12px", marginTop: 8 }}>
                  <div>
                    <div style={{ fontSize: 10.5, color: GREEN, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4 }}>✓ Captured</div>
                    <div style={{ fontSize: 13, fontWeight: 700, fontFamily: "monospace", marginTop: 2 }}>{existingBarcode}</div>
                  </div>
                  <button onClick={() => setExistingBarcode("")} style={{ border: "none", background: "none", color: SLATE, cursor: "pointer", fontSize: 12, fontFamily: SANS }}>Clear</button>
                </div>
              )}
              {!existingBarcode && (
                <div style={{ fontSize: 11, color: SLATE, marginTop: 6 }}>
                  No barcode on this box? No problem — leave this blank and it'll just get a fresh TraceNut label once registered.
                </div>
              )}
            </div>
          )}

          <div style={{fontSize:10.5,fontWeight:800,color:SLATE,letterSpacing:.6,margin:"16px 0 10px"}}>PRODUCT</div>
          {/* Level 1 — Product line */}
          <Field label="Product line">
            <select
              value={lineId}
              onChange={(e) => setLineId(e.target.value)}
              style={inputStyle}
            >
              {allLines.length === 0 && <option value="">No product lines yet</option>}
              {allLines.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </Field>

          {/* Level 2 — Flavour */}
          <Field label="Product">
            {flavoursForLine.length === 0 ? (
              <div style={{ ...inputStyle, color: SLATE, background: PAPER }}>
                No flavours yet — add one via "+ Create → Product"
              </div>
            ) : (
              <select
                value={flavour}
                onChange={(e) => setFlavour(e.target.value)}
                style={inputStyle}
              >
                {flavoursForLine.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            )}
          </Field>

          {/* Level 3 — Pack size */}
          <Field label="SKU / Pack Size">
            {sizesForFlavour.length === 0 ? (
              <div style={{ ...inputStyle, color: SLATE, background: PAPER }}>
                No sizes yet for this flavour
              </div>
            ) : (
              <select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                style={inputStyle}
              >
                {sizesForFlavour.map((p) => (
                  <option key={p.id} value={p.id}>{p.size} — lot code {p.code}</option>
                ))}
              </select>
            )}
          </Field>

          {/* Summary banner — shows exactly what's selected */}
          {selectedProduct && (
            <div className="selected-sku-card" style={{ background: "#F8FAFC",border:`1px solid ${LINE}`, borderRadius: 7, padding: "10px 14px", marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 10, color: SLATE, marginBottom: 3, textTransform: "uppercase", letterSpacing: 0.5 }}>Selected SKU</div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: INK }}>
                  {selectedLine?.name} / {selectedProduct.productName||selectedProduct.flavour} / {selectedProduct.size}
                </div>
                <div style={{fontSize:11,color:SLATE,marginTop:5}}>SKU: <b>{selectedProduct.skuCode}</b> · Lot Prefix: <b>{selectedProduct.lotCodePrefix||selectedProduct.code}</b> · Barcode: <b>{selectedProduct.retailBarcode||"Not registered"}</b></div>
              </div>
            </div>
          )}

          <div className="form-section-label" style={{fontSize:10.5,fontWeight:800,color:SLATE,letterSpacing:.6,margin:"16px 0 10px"}}>{batchMode==="manufacture"?"PRODUCTION PLAN":"QUANTITY"}</div><div className="production-plan-grid" style={{ display: "grid", gridTemplateColumns: isMobile?"1fr":"1fr 1fr", gap: 12 }}>
            <Field label={batchMode === "manufacture" ? "Planned quantity" : "Quantity on hand"}>
              <input
                type="number"
                value={batchMode === "manufacture" ? qty : existingQty}
                onChange={(e) => (batchMode === "manufacture" ? setQty(Number(e.target.value)) : setExistingQty(Number(e.target.value)))}
                style={inputStyle}
              />
            </Field>
            {batchMode === "manufacture" ? (
              <Field label="Production deadline">
                <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} style={inputStyle} />
              </Field>
            ) : (
              <Field label="Note (optional)">
                <input value={existingNote} onChange={(e) => setExistingNote(e.target.value)} placeholder="e.g. carried over from before" style={inputStyle} />
              </Field>
            )}
          </div>
          <div style={{display:"grid",gridTemplateColumns:isMobile?"1fr":"1fr 1fr",gap:12,fontSize:10.5,color:SLATE,marginTop:-7,marginBottom:10}}><span>{batchMode==="manufacture"?"Number of finished units expected from this batch.":"Current physical units being registered."}</span><span>{batchMode==="manufacture"?"Target date for completing production.":"Optional context for this stock record."}</span></div>

          {batchMode === "manufacture" ? (
            <>
              <div style={{ marginTop: 4, marginBottom: 16 }}>
                <div style={{ fontSize: 11, color: SLATE, marginBottom: 8, background: "#EFF3FE", padding: "8px 10px", borderRadius: 5, border: `1px solid ${BLUE}22` }}>Material availability is calculated from current approved inventory. Stock is deducted according to each recipe stage.</div>
                <details open={recipeOpen} onToggle={e=>setRecipeOpen(e.currentTarget.open)} style={{border:`1px solid ${LINE}`,borderRadius:7,overflow:"hidden"}}><summary style={{padding:"10px 12px",cursor:"pointer",fontSize:12,fontWeight:700,background:"#FAFBFC"}}>Recipe &amp; Material Availability <span style={{fontWeight:400,color:SLATE}}>· {recipe?"Recipe configured":"Recipe missing"} · {recipeAvailability.length} required · {recipeAvailability.filter(x=>x.av.ok).length} available · {recipeAvailability.filter(x=>!x.av.ok).length} shortages</span></summary><div style={{padding:8}}>
                {recipe ? (
                  <div style={{ border: `1px solid ${LINE}`, borderRadius: 6, overflow: "hidden" }}>
                    {["Filled", "Packed", "Sealed"].map((stage) => {
                      const stageItems = (recipe?.items || []).filter((it) => it.stage === stage);
                      if (stageItems.length === 0) return null;
                      const stageLabel = stage === "Filled" ? "Consumed at Batch Creation" : stage === "Packed" ? "Consumed at Packing" : "Consumed at Sealing";
                      return (
                        <div key={stage}>
                          <div style={{ padding: "6px 12px", background: stage === "Filled" ? "#F0F4FF" : stage === "Packed" ? "#FDF8F0" : "#F0FAF4", fontSize: 10.5, fontWeight: 700, color: stage === "Filled" ? BLUE_DARK : stage === "Packed" ? AMBER : GREEN, letterSpacing: 0.4 }}>
                            {stageLabel}
                          </div>
                          {stageItems.map((it) => {
                            const needed = it.qtyPerUnit * (qty || 0);
                            const av = availabilityFor(it.material_id, needed);
                            return (
                              <div key={it.material_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 12px", borderTop: `1px solid ${LINE}` }}>
                                <div>
                                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{av.name}</div>
                                  <div style={{ fontSize: 11, color: SLATE }}>
                                    Will use: <b style={{ color: INK }}>{fmtQty(av.unit, needed)} {av.unit}</b>
                                    {" · "}Currently in stock: <b style={{ color: av.ok ? GREEN : RED }}>{fmtQty(av.unit, av.have)} {av.unit}</b>
                                    {" · "}After: <b style={{ color: av.ok ? INK : RED }}>{fmtQty(av.unit, av.have - needed)} {av.unit}</b>
                                  </div>
                                </div>
                                <Pill text={av.ok ? (av.have-needed < needed*.25 ? "Low Stock":"Available") : "Insufficient"} tone={av.ok ? "good" : "bad"} />
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <RecipeEditor
                    key={`${selectedProduct?.line_id}|${selectedProduct?.flavour}|${selectedProduct?.size}`}
                    line={selectedLine}
                    flavour={selectedProduct?.flavour}
                    size={selectedProduct?.size}
                    lineMaterials={store.rawMaterials.filter((m) => m.line_id === selectedProduct?.line_id)}
                    onSave={(recipeItems) => onSaveRecipe(selectedProduct.line_id, selectedProduct.size, selectedProduct.flavour, recipeItems)}
                  />
                )}</div></details>
              </div>

              <div style={{fontSize:11.5,fontWeight:700,color:recipe?GREEN:RED,marginBottom:7}}>{recipe?"Ready to create":"Cannot create batch — Recipe missing"}</div><Button kind="primary" style={{width:"100%"}} disabled={!recipe||createSubmitting} onClick={submitBatchCreation}>{createSubmitting?"Creating Batch...":"Create Batch"}</Button>
              {productionMessage&&<div role="status" style={{fontSize:11.5,color:AMBER,marginTop:8}}>{productionMessage}</div>}
              <div style={{ fontSize: 11, color: SLATE, marginTop: 10 }}>
                {recipe
                  ? "Creating deducts Filled-stage materials instantly. Packed-stage and Sealed-stage materials deduct automatically when you advance the batch to that stage."
                  : "Define the recipe above first — a batch can't be created until TraceNut knows what materials it consumes."}
              </div>
            </>
          ) : (
            <>
              <Button
                kind="primary"
                disabled={!productId || !existingQty || existingQty <= 0 || !finishedGoodsWarehouseId}
                onClick={() => {
                  onRegisterExistingStock(productId, existingQty, existingNote, existingBarcode || null, finishedGoodsWarehouseId);
                  setExistingNote("");
                  setExistingBarcode("");
                }}
              >
                Register stock
              </Button>
              <div style={{ fontSize: 11, color: SLATE, marginTop: 10 }}>
                This stock will be registered as approved and available for packing. Raw materials will not be deducted.
              </div>
            </>
          )}
        </Card>

        <Card className="production-batches-card">
          <div style={{ fontWeight: 800, marginBottom: 10, fontSize: 16 }}>Production Batches</div><div className="batch-summary-chips" style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>{[["Total",batchCounts.total],["In Progress",batchCounts.inProgress],["Awaiting Inspection",batchCounts.awaiting],["Completed",batchCounts.completed]].map(([label,value])=><span key={label} style={{padding:"5px 8px",border:`1px solid ${LINE}`,borderRadius:99,fontSize:10.5}}><small>{label}</small><b>{value}</b></span>)}</div>
          <div className="inspection-warehouse-card" style={{padding:10,background:"#F8FAFC",border:`1px solid ${LINE}`,borderRadius:7,marginBottom:12}}><Field label="Inspection Warehouse"><select value={finishedGoodsWarehouseId} onChange={e=>setFinishedGoodsWarehouseId(e.target.value)} style={inputStyle}><option value="">Select active warehouse…</option>{store.warehouses.filter(w=>w.status==="ACTIVE").map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field><div style={{fontSize:10.5,color:SLATE}}>Select the warehouse where approved finished goods will be recorded.</div></div>
          {store.batches.length>0&&<div style={{display:"grid",gridTemplateColumns:isMobile?"1fr":"2fr 1fr 1fr",gap:8,marginBottom:12}}><input value={batchSearch} onChange={e=>setBatchSearch(e.target.value)} placeholder="Search batch code, product, SKU" aria-label="Search production batches" style={inputStyle}/><select value={batchStatusFilter} onChange={e=>setBatchStatusFilter(e.target.value)} aria-label="Filter batches by status" style={inputStyle}><option value="">All statuses</option>{["Filled","Packed","Awaiting Inspection","Approved"].map(x=><option key={x}>{x}</option>)}</select><select value={batchLineFilter} onChange={e=>setBatchLineFilter(e.target.value)} aria-label="Filter batches by product line" style={inputStyle}><option value="">All product lines</option>{store.productLines.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
          {store.batches.length === 0 && <div className="production-empty-state" style={{ color: SLATE, textAlign:"center",padding:"42px 18px" }}><div className="empty-state-icon" aria-hidden="true">◇</div><div style={{fontSize:15,fontWeight:800,color:INK,marginBottom:7}}>No production batches yet</div><div style={{fontSize:12,lineHeight:1.6}}>Create a manufacturing batch to begin tracking materials, production stages, inspection, and finished goods.</div></div>}
          {visibleBatches.map((b) => {
            const product = store.products.find((p) => p.id === b.product_id);
            const line = store.productLines.find((l) => l.id === product?.line_id);
            const currentIndex = stageOrder.indexOf(b.stage);
            const nextStage = stageOrder[currentIndex + 1];
            return (
              <div key={b.id} style={{ padding: 14, border: `1px solid ${LINE}`,borderRadius:8,marginBottom:10,background:"#fff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span><span style={{ color: SLATE, fontWeight: 600 }}>{line?.name} · </span>
                      {product?.flavour} · {product?.size} <span style={{ color: SLATE, fontWeight: 400 }}>— {b.code}</span></span>
                      {b.backfilled && <Pill text="Pre-existing stock" tone="blue" />}
                    </div>
                    <div style={{ fontSize: 12, color: SLATE }}>
                      {b.backfilled ? `${b.qty} registered` : `${b.qty} planned`} · {b.remaining} not yet packed · {b.backfilled ? "added" : "created"} {fmtDate(b.createdAt)}
                      {b.deadline && <> · due {b.deadline}</>}
                      {" · "}
                      <button onClick={() => setLabelOpen((o) => ({ ...o, [b.id]: !o[b.id] }))} style={{ border: "none", background: "none", color: BLUE, fontSize: 11.5, cursor: "pointer", padding: 0, fontFamily: SANS }}>
                        {labelOpen[b.id] ? "hide label" : "🏷 view label"}
                      </button>
                    </div>
                  </div>
                </div>

                {labelOpen[b.id] && (
                  <div style={{ marginBottom: 12, border: `1.5px solid ${INK}`, borderRadius: 6, padding: "14px", maxWidth: 320, background: "#fff" }}>
                    <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
                      <BarcodeLabel value={b.ean13} height={55} />
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>Lot {b.code}</div>
                    <div style={{ fontSize: 12, marginTop: 2 }}>{line?.name} — {product?.flavour} · {product?.size}</div>
                    <div style={{ fontSize: 11.5, color: SLATE, marginTop: 4, lineHeight: 1.7 }}>
                      {b.backfilled ? "Registered qty" : "Planned qty"}: <b style={{ color: INK }}>{b.qty}</b>
                      <br />
                      Scan this at Orders → Pack a carton to pull up this lot instantly.
                      {b.originalEan13 && (
                        <>
                          <br />
                          Old boxes' existing barcode <b style={{ color: INK, fontFamily: "monospace" }}>{b.originalEan13}</b> is also recognized — no need to relabel them first.
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Materials consumed summary — shows exactly what was/will be deducted per stage.
                    Skipped for backfilled batches: nothing was actually deducted for pre-existing
                    stock, so showing green checkmarks here would be actively misleading. */}
                {!b.backfilled && (() => {
                  const bProduct = store.products.find((p) => p.id === b.product_id);
                  const bRecipe = recipeFor(store.recipes, bProduct);
                  if (!bRecipe?.items?.length) return null;
                  const stagesDone = stageOrder.slice(0, currentIndex + 1);
                  const consumed = bRecipe.items.filter((it) => stagesDone.includes(it.stage));
                  const pending  = bRecipe.items.filter((it) => !stagesDone.includes(it.stage));
                  return (
                    <div style={{ background: "#F8F9FB", border: `1px solid ${LINE}`, borderRadius: 6, padding: "8px 12px", marginBottom: 12, fontSize: 11.5 }}>
                      <div style={{ fontWeight: 700, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, color: SLATE, marginBottom: 6 }}>Materials consumed from inventory</div>
                      {consumed.map((it) => {
                        const mat = store.rawMaterials.find((m) => m.id === it.material_id);
                        const used = it.qtyPerUnit * b.qty;
                        return (
                          <div key={it.material_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                            <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                              <span style={{ width: 14, height: 14, borderRadius: "50%", background: GREEN, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 8, color: "#fff", fontWeight: 800, flexShrink: 0 }}>✓</span>
                              <span style={{ color: GREEN, fontWeight: 600 }}>{mat?.name}</span>
                              <span style={{ color: SLATE }}>at {it.stage} stage</span>
                            </span>
                            <span style={{ fontWeight: 700, color: GREEN }}>−{fmtQty(mat?.unit, used)} {mat?.unit}</span>
                          </div>
                        );
                      })}
                      {pending.map((it) => {
                        const mat = store.rawMaterials.find((m) => m.id === it.material_id);
                        const will = it.qtyPerUnit * b.qty;
                        return (
                          <div key={it.material_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3, opacity: 0.55 }}>
                            <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                              <span style={{ width: 14, height: 14, borderRadius: "50%", border: `1.5px dashed ${SLATE}`, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 9, color: SLATE, flexShrink: 0 }}>…</span>
                              <span style={{ color: SLATE }}>{mat?.name}</span>
                              <span style={{ color: SLATE }}>at {it.stage} stage</span>
                            </span>
                            <span style={{ color: SLATE }}>−{fmtQty(mat?.unit, will)} {mat?.unit} pending</span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}

                <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
                  {stageOrder.map((st, i) => (
                    <React.Fragment key={st}>
                      <div style={{ textAlign: "center", flex: "0 0 auto" }}>
                        <div
                          style={{
                            width: 26, height: 26, borderRadius: "50%",
                            background: i <= currentIndex ? BLUE : "#fff",
                            border: `1.5px solid ${i <= currentIndex ? BLUE : LINE}`,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            fontSize: 12, fontWeight: 700, color: i <= currentIndex ? "#fff" : SLATE, margin: "0 auto",
                          }}
                        >
                          {i < currentIndex ? "✓" : i + 1}
                        </div>
                        <div style={{ fontSize: 10.5, marginTop: 4, fontWeight: i === currentIndex ? 700 : 400, color: i === currentIndex ? INK : SLATE }}>{st}</div>
                      </div>
                      {i < stageOrder.length - 1 && <div style={{ flex: 1, height: 2, background: i < currentIndex ? BLUE : LINE, marginBottom: 16 }} />}
                    </React.Fragment>
                  ))}
                </div>

                <div style={{ fontSize: 11.5, color: SLATE, marginBottom: 10, fontStyle: "italic" }}>
                  Currently: <b style={{ fontStyle: "normal", color: INK }}>{b.stage}</b> — {stageMeaning[b.stage]}
                </div>

                {b.backfilled && (
                  <div style={{ marginBottom: 12, fontSize: 11.5, color: SLATE, fontStyle: "italic" }}>
                    No materials checklist — this batch was registered as pre-existing stock, not manufactured through TraceNut.
                  </div>
                )}

                {/* Running BOM checklist — every material, ticked off as stages complete.
                    Skipped for backfilled batches, same reasoning as above. */}
                {!b.backfilled && (() => {
                  const bProduct = store.products.find((p) => p.id === b.product_id);
                  const bRecipe = recipeFor(store.recipes, bProduct);
                  return (
                    <BatchMaterialChecklist
                      batch={b}
                      recipe={bRecipe}
                      rawMaterials={store.rawMaterials}
                    />
                  );
                })()}

                {nextStage ? (
                  <Button kind="primary" disabled={!!processingBatches[b.id]} onClick={() => submitStageAction(b)}>{processingBatches[b.id]?"Processing...":`Mark as "${nextStage}" →`}</Button>
                ) : !b.inspected ? (
                  <Pill text="Sealed — awaiting finished-goods inspection below" tone="warn" />
                ) : b.remaining > 0 ? (
                  <Pill text={`✓ Inspected — ${b.remaining} good units ready to pack into a carton (see Orders)`} tone="good" />
                ) : (b.reworkQty || 0) > 0 ? (
                  <Pill text="All units in rework — complete rework below" tone="warn" />
                ) : (
                  <Pill text="✓ Fully sealed, inspected, and packed — none left in this lot" tone="default" />
                )}

                {/* Finished-goods inspection — required before packing */}
                {b.stage === "Sealed" && !b.inspected && (() => {
                  const draft = inspectDraft[b.id] || {};
                  const lossQty  = Number(draft.lossQty  || 0);
                  const reworkQty = Number(draft.reworkQty || 0);
                  const lossReasons  = draft.lossReasons  || [""];  // always at least 1 slot
                  const reworkReasons = draft.reworkReasons || [""];
                  const totalBad = lossQty + reworkQty;
                  const good = Math.max(0, b.remaining - totalBad);
                  const overLimit = totalBad > b.remaining;

                  function patchDraft(patch) {
                    setInspectDraft((d) => ({ ...d, [b.id]: { ...d[b.id], ...patch } }));
                  }

                  const lossReasonSuggestions  = ["Seal failure", "Underweight", "Foreign matter", "Wrong label", "Damaged packaging", "Moisture damage", "Expired batch"];
                  const reworkReasonSuggestions = ["Re-seal required", "Label misprint", "Underweight — needs top-up", "Wrong sticker applied", "Box damaged — repack"];

                  // valid if any loss reasons filled when qty>0, same for rework
                  const lossOk  = lossQty  === 0 || lossReasons.some((r) => r.trim());
                  const reworkOk = reworkQty === 0 || reworkReasons.some((r) => r.trim());
                  const canComplete = !overLimit && lossOk && reworkOk;

                  function ReasonList({ qty, reasons, accent, suggestions, onChange }) {
                    if (qty === 0) return null;
                    return (
                      <div style={{ marginTop: 8, paddingLeft: 4 }}>
                        {reasons.map((r, i) => (
                          <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 5 }}>
                            <div style={{ width: 18, height: 18, borderRadius: "50%", background: accent + "22", border: `1.5px solid ${accent}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 800, color: accent, flexShrink: 0 }}>
                              {i + 1}
                            </div>
                            <input
                              list={`suggestions-${b.id}-${accent}-${i}`}
                              placeholder={i === 0 ? "Type or pick a reason…" : "Another reason (optional)…"}
                              value={r}
                              onChange={(e) => {
                                const updated = reasons.map((x, j) => j === i ? e.target.value : x);
                                onChange(updated);
                              }}
                              style={{ ...inputStyle, flex: 1, borderColor: (i === 0 && !r.trim() && qty > 0) ? accent : LINE, fontSize: 12 }}
                            />
                            <datalist id={`suggestions-${b.id}-${accent}-${i}`}>
                              {suggestions.map((s) => <option key={s} value={s} />)}
                            </datalist>
                            {reasons.length > 1 && (
                              <button
                                onClick={() => onChange(reasons.filter((_, j) => j !== i))}
                                style={{ border: "none", background: "none", color: SLATE, cursor: "pointer", fontSize: 14, lineHeight: 1 }}
                              >✕</button>
                            )}
                          </div>
                        ))}
                        <button
                          onClick={() => onChange([...reasons, ""])}
                          style={{ border: "none", background: "none", color: accent, fontSize: 11.5, fontWeight: 600, cursor: "pointer", padding: "2px 0 0 24px" }}
                        >
                          + Add another reason
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div style={{ marginTop: 12, border: `1.5px dashed ${AMBER}`, borderRadius: 8, background: "#FDFAF4", overflow: "hidden" }}>
                      {/* Header */}
                      <div style={{ padding: "10px 14px", background: "#F5EDD4", borderBottom: `1px solid ${AMBER}44`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700 }}>Finished-goods inspection</div>
                          <div style={{ fontSize: 11.5, color: SLATE, marginTop: 1 }}>
                            {b.remaining} sealed units — enter quantities below, then fill in reason(s) for each
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 11, color: SLATE }}>Passing as good</div>
                          <div style={{ fontSize: 22, fontWeight: 800, color: overLimit ? RED : GREEN }}>{overLimit ? "!" : good}</div>
                        </div>
                      </div>

                      <div style={{ padding: "16px 14px 12px" }}>
                        {/* REJECTED / SCRAP */}
                        <div style={{ marginBottom: 18 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: RED, textTransform: "uppercase", letterSpacing: 0.4, width: 130, flexShrink: 0 }}>
                              ✕ Rejected / Scrap
                            </div>
                            <input
                              type="number" min={0} max={b.remaining}
                              placeholder="0"
                              value={draft.lossQty ?? ""}
                              onChange={(e) => patchDraft({ lossQty: e.target.value, lossReasons: [""] })}
                              style={{ ...inputStyle, width: 100, borderColor: RED + "66", fontWeight: 700, fontSize: 14 }}
                            />
                            <span style={{ fontSize: 12, color: SLATE }}>units</span>
                            {lossQty > 0 && <span style={{ fontSize: 11.5, color: RED, fontWeight: 600 }}>— add reason(s) below</span>}
                          </div>
                          <ReasonList
                            qty={lossQty}
                            reasons={lossReasons}
                            accent={RED}
                            suggestions={lossReasonSuggestions}
                            onChange={(updated) => patchDraft({ lossReasons: updated })}
                          />
                          {lossQty > 0 && !lossReasons.some((r) => r.trim()) && (
                            <div style={{ fontSize: 11, color: RED, marginTop: 4, paddingLeft: 4 }}>At least one reason is required for rejected units.</div>
                          )}
                        </div>

                        {/* REWORK */}
                        <div style={{ paddingTop: 14, borderTop: `1px solid ${LINE}`, marginBottom: 14 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: AMBER, textTransform: "uppercase", letterSpacing: 0.4, width: 130, flexShrink: 0 }}>
                              ⟳ Needs Rework
                            </div>
                            <input
                              type="number" min={0} max={b.remaining}
                              placeholder="0"
                              value={draft.reworkQty ?? ""}
                              onChange={(e) => patchDraft({ reworkQty: e.target.value, reworkReasons: [""] })}
                              style={{ ...inputStyle, width: 100, borderColor: AMBER + "99", fontWeight: 700, fontSize: 14 }}
                            />
                            <span style={{ fontSize: 12, color: SLATE }}>units</span>
                            {reworkQty > 0 && <span style={{ fontSize: 11.5, color: AMBER, fontWeight: 600 }}>— add reason(s) below</span>}
                          </div>
                          <ReasonList
                            qty={reworkQty}
                            reasons={reworkReasons}
                            accent={AMBER}
                            suggestions={reworkReasonSuggestions}
                            onChange={(updated) => patchDraft({ reworkReasons: updated })}
                          />
                          {reworkQty > 0 && !reworkReasons.some((r) => r.trim()) && (
                            <div style={{ fontSize: 11, color: AMBER, marginTop: 4, paddingLeft: 4 }}>At least one reason is required for rework units.</div>
                          )}
                        </div>

                        {overLimit && <div style={{ fontSize: 12, color: RED, marginBottom: 10, fontWeight: 600 }}>Total rejected + rework ({totalBad}) exceeds batch size ({b.remaining}).</div>}

                        {/* Summary + complete */}
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 10, borderTop: `1px solid ${LINE}` }}>
                          <div style={{ fontSize: 12, color: SLATE }}>
                            <span style={{ color: GREEN, fontWeight: 700 }}>{good} good</span>
                            {lossQty  > 0 && <> · <span style={{ color: RED,   fontWeight: 700 }}>{lossQty} scrapped</span></>}
                            {reworkQty > 0 && <> · <span style={{ color: AMBER, fontWeight: 700 }}>{reworkQty} to rework</span></>}
                            {" "}out of {b.remaining}
                          </div>
                          <Button
                            kind="primary"
                            disabled={!canComplete||!!processingInspections[b.id]}
                            onClick={() => submitInspection(
                              b,
                              lossQty  > 0 ? [{ qty: lossQty,  reason: lossReasons.filter((r) => r.trim()).join("; ") || "no reason given" }] : [],
                              reworkQty > 0 ? [{ qty: reworkQty, reason: reworkReasons.filter((r) => r.trim()).join("; ") || "no reason given" }] : []
                            )}
                          >
                            {processingInspections[b.id]?"Processing Inspection...":"Complete inspection →"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Rework loop — reworked units re-inspected before rejoining stock */}
                {b.inspected && (b.reworkQty || 0) > 0 && (() => {
                  const draft = reworkDraft[b.id] || {};
                  const scrapQty = Number(draft.scrapQty || 0);
                  const scrapReasons = draft.scrapReasons || [""];
                  const good = Math.max(0, b.reworkQty - scrapQty);
                  const overLimit = scrapQty > b.reworkQty;
                  const scrapOk = scrapQty === 0 || scrapReasons.some((r) => r.trim());
                  const canComplete = !overLimit && scrapOk;
                  const scrapReasonSuggestions = ["Could not reseal", "Further damage during rework", "Material mismatch", "Quality still failing", "Operator error"];

                  function patchRework(patch) {
                    setReworkDraft((d) => ({ ...d, [b.id]: { ...d[b.id], ...patch } }));
                  }

                  return (
                    <div style={{ marginTop: 12, border: `1.5px dashed ${BLUE}`, borderRadius: 8, background: "#F3F6FE", overflow: "hidden" }}>
                      <div style={{ padding: "10px 14px", background: "#E7EDFC", borderBottom: `1px solid ${BLUE}44`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: BLUE_DARK }}>Rework re-inspection — {b.reworkQty} units</div>
                          <div style={{ fontSize: 11.5, color: SLATE, marginTop: 1 }}>Enter how many still couldn't pass, with reason(s). Everything else re-joins packable stock.</div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 11, color: SLATE }}>Passing as good</div>
                          <div style={{ fontSize: 22, fontWeight: 800, color: overLimit ? RED : GREEN }}>{overLimit ? "!" : good}</div>
                        </div>
                      </div>

                      <div style={{ padding: "16px 14px 12px" }}>
                        <div style={{ marginBottom: 14 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: RED, textTransform: "uppercase", letterSpacing: 0.4, width: 130, flexShrink: 0 }}>
                              ✕ Still can't pass
                            </div>
                            <input
                              type="number" min={0} max={b.reworkQty}
                              placeholder="0"
                              value={draft.scrapQty ?? ""}
                              onChange={(e) => patchRework({ scrapQty: e.target.value, scrapReasons: [""] })}
                              style={{ ...inputStyle, width: 100, borderColor: RED + "66", fontWeight: 700, fontSize: 14 }}
                            />
                            <span style={{ fontSize: 12, color: SLATE }}>units</span>
                            {scrapQty > 0 && <span style={{ fontSize: 11.5, color: RED, fontWeight: 600 }}>— add reason(s) below</span>}
                          </div>
                          {scrapQty > 0 && (
                            <div style={{ marginTop: 8, paddingLeft: 4 }}>
                              {scrapReasons.map((r, i) => (
                                <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 5 }}>
                                  <div style={{ width: 18, height: 18, borderRadius: "50%", background: RED + "22", border: `1.5px solid ${RED}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 800, color: RED, flexShrink: 0 }}>
                                    {i + 1}
                                  </div>
                                  <input
                                    list={`scrap-reasons-${b.id}-${i}`}
                                    placeholder={i === 0 ? "Type or pick a reason…" : "Another reason (optional)…"}
                                    value={r}
                                    onChange={(e) => {
                                      const updated = scrapReasons.map((x, j) => j === i ? e.target.value : x);
                                      patchRework({ scrapReasons: updated });
                                    }}
                                    style={{ ...inputStyle, flex: 1, borderColor: (i === 0 && !r.trim()) ? RED : LINE, fontSize: 12 }}
                                  />
                                  <datalist id={`scrap-reasons-${b.id}-${i}`}>
                                    {scrapReasonSuggestions.map((s) => <option key={s} value={s} />)}
                                  </datalist>
                                  {scrapReasons.length > 1 && (
                                    <button onClick={() => patchRework({ scrapReasons: scrapReasons.filter((_, j) => j !== i) })} style={{ border: "none", background: "none", color: SLATE, cursor: "pointer", fontSize: 14 }}>✕</button>
                                  )}
                                </div>
                              ))}
                              <button onClick={() => patchRework({ scrapReasons: [...scrapReasons, ""] })} style={{ border: "none", background: "none", color: RED, fontSize: 11.5, fontWeight: 600, cursor: "pointer", padding: "2px 0 0 24px" }}>
                                + Add another reason
                              </button>
                            </div>
                          )}
                          {scrapQty > 0 && !scrapReasons.some((r) => r.trim()) && (
                            <div style={{ fontSize: 11, color: RED, marginTop: 4, paddingLeft: 4 }}>At least one reason required.</div>
                          )}
                        </div>

                        {overLimit && <div style={{ fontSize: 12, color: RED, marginBottom: 10, fontWeight: 600 }}>Scrap qty ({scrapQty}) exceeds rework batch ({b.reworkQty}).</div>}

                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 10, borderTop: `1px solid ${LINE}` }}>
                          <div style={{ fontSize: 12, color: SLATE }}>
                            <span style={{ color: GREEN, fontWeight: 700 }}>{good} rejoin packable stock</span>
                            {scrapQty > 0 && <> · <span style={{ color: RED, fontWeight: 700 }}>{scrapQty} scrapped</span></>}
                          </div>
                          <Button
                            kind="primary"
                            disabled={!canComplete}
                            onClick={() => onCompleteRework(
                              b.id,
                              good,
                              scrapQty > 0 ? [{ qty: scrapQty, reason: scrapReasons.filter((r) => r.trim()).join("; ") || "no reason given" }] : []
                            )}
                          >
                            Complete rework →
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {b.stage === "Sealed" && b.inspected && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${LINE}` }}>
                    {b.actualQty === null ? (
                      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                        <Field label={`Actual quantity produced (planned ${b.qty})`}>
                          <input
                            type="number"
                            value={actualDraft[b.id] ?? b.qty}
                            onChange={(e) => setActualDraft((d) => ({ ...d, [b.id]: Number(e.target.value) }))}
                            style={{ ...inputStyle, width: 140 }}
                          />
                        </Field>
                        <Button kind="ghost" onClick={() => onConfirmActual(b.id, actualDraft[b.id] ?? b.qty)}>Record actual</Button>
                      </div>
                    ) : (
                      <div style={{ fontSize: 12, color: SLATE }}>
                        Planned {b.qty} · Actual <b style={{ color: INK }}>{b.actualQty}</b>
                        {b.actualQty !== b.qty && <span style={{ color: b.actualQty < b.qty ? AMBER : GREEN }}> ({b.actualQty > b.qty ? "+" : ""}{b.actualQty - b.qty})</span>}
                        <div style={{ fontSize: 10.5, color: SLATE, marginTop: 2 }}>Recorded for the record — doesn't change what's available to pack above.</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      </div>

      {showExistingScanner && (
        <BarcodeScannerModal
          title="Scan the box's existing barcode"
          hint="This captures the barcode already printed on the box — TraceNut will remember it alongside its own new label"
          onDetected={(value) => {
            setShowExistingScanner(false);
            setExistingBarcode(value);
          }}
          onClose={() => setShowExistingScanner(false)}
        />
      )}
    </div>
  );
}

/* ============================================================
   ORDERS
   ============================================================ */
function Orders({ store, onPackCarton, onSealCarton, onReserve, onCancelReserve, onDispatch, onReturn, onAdvanceStatus, onLabelPrinted, setTab }) {
  const isMobile = useIsMobile();
  const [ordersTab,setOrdersTab]=useState("create");
  const [packMode, setPackMode] = useState("scan"); // "scan" | "dropdown"
  const [batchId, setBatchId] = useState("");
  const [packQty, setPackQty] = useState(10);
  const [packWarehouseId, setPackWarehouseId] = useState("");
  const [labelOpen, setLabelOpen] = useState({});
  /* Reservation picker state per carton — cascades category → destination → location */
  const [pickerByCarton, setPickerByCarton] = useState({}); // { [cartonId]: { category, destinationId, locationId } }
  /* Scan-to-pack: type/scan a lot code, look it up against packable batches */
  const [scanCode, setScanCode] = useState("");
  const [scanError, setScanError] = useState("");
  const [showPackScanner, setShowPackScanner] = useState(false);
  /* Simulate phone scan — one open "phone" panel per carton at a time */
  const [phoneScanFor, setPhoneScanFor] = useState(null); // carton id
  const [phoneStep, setPhoneStep] = useState("ask"); // "ask" | "pick" | "done"
  const [phonePicker, setPhonePicker] = useState({}); // { category, destinationId, locationId }
  const [showDispatchScanner, setShowDispatchScanner] = useState(false);
  const [dispatchScanError, setDispatchScanError] = useState("");
  const [viewingCarton, setViewingCarton] = useState(null);
  const [cartonSearch, setCartonSearch] = useState("");
  const [cartonWarehouseFilter, setCartonWarehouseFilter] = useState("");
  const [cartonStatusFilter, setCartonStatusFilter] = useState("");
  const [cartonDestinationFilter, setCartonDestinationFilter] = useState("");
  const [cartonSort, setCartonSort] = useState("newest");
  const [dispatchDetailsByCarton, setDispatchDetailsByCarton] = useState({});
  const orderDestinations = normalizeDestinations(store.destinations);
  const searchedCartons = store.cartons.filter((raw) => {
    const c = normalizeCarton(raw, store); const destination = orderDestinations.find((d) => d.id === c.reserved_destination_id); const warehouse = store.warehouses.find((w) => w.id === c.warehouse_id);
    return [c.code, c.status, destination?.name, c.destinationNameSnapshot, warehouse?.name, c.warehouseNameSnapshot, c.trackingNumber, ...c.lines.flatMap((l) => [l.productNameSnapshot, l.flavourSnapshot, l.sizeSnapshot, l.batchCodeSnapshot])].join(" ").toLowerCase().includes(cartonSearch.trim().toLowerCase());
  });
  const visibleCartons=searchedCartons.filter(raw=>{
    const c=normalizeCarton(raw,store),status=c.status;
    if(ordersTab==="packed"&&!['Packed','Reserved'].includes(status))return false;
    if(ordersTab==="dispatch"&&status!=="Reserved")return false;
    if(ordersTab==="history"&&!['Packed','Reserved','Dispatched','In Transit','Delivered','Returned','Cancelled'].includes(status))return false;
    if(cartonWarehouseFilter&&c.warehouse_id!==cartonWarehouseFilter)return false;
    if(cartonStatusFilter&&status!==cartonStatusFilter)return false;
    if(cartonDestinationFilter&&c.reserved_destination_id!==cartonDestinationFilter)return false;
    return ordersTab!=="create";
  }).sort((a,b)=>{
    const left=new Date(normalizeCarton(a,store).packedAt||a.createdAt||0).getTime(),right=new Date(normalizeCarton(b,store).packedAt||b.createdAt||0).getTime();
    return cartonSort==="oldest"?left-right:right-left;
  });
  const normalizedCartons=store.cartons.map(c=>normalizeCarton(c,store));
  const todayKey=new Date().toISOString().slice(0,10);
  const orderSummary={
    packed:normalizedCartons.filter(c=>c.status==="Packed").length,
    reserved:normalizedCartons.filter(c=>c.status==="Reserved").length,
    units:visibleCartons.reduce((sum,c)=>sum+normalizeCarton(c,store).totalUnits,0),
    warehouses:new Set(visibleCartons.map(c=>normalizeCarton(c,store).warehouse_id).filter(Boolean)).size,
    awaiting:normalizedCartons.filter(c=>c.status==="Reserved").length,
    plannedToday:normalizedCartons.filter(c=>c.status==="Reserved"&&String(c.plannedDispatchDate||"").slice(0,10)===todayKey).length,
    dispatchedToday:normalizedCartons.filter(c=>['Dispatched','In Transit','Delivered'].includes(c.status)&&String(c.dispatchedAt||"").slice(0,10)===todayKey).length,
    overdue:normalizedCartons.filter(c=>c.status==="Reserved"&&c.plannedDispatchDate&&String(c.plannedDispatchDate).slice(0,10)<todayKey).length
  };

  /* Only sealed AND inspected batches can be packed; oldest lots first (FIFO). */
  const packableBatches = store.batches
    .filter((b) => b.stage === "Sealed" && b.inspected && b.remaining > 0)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  const selectedBatch = store.batches.find((b) => b.id === batchId);

  /* Look up a packable batch by its lot code, its TraceNut-generated
     EAN-13, OR its original pre-existing barcode (for backfilled stock
     that was scanned from an old box during registration — see
     registerExistingStock). All three resolve to the same batch. */
  const scannedBatch = packableBatches.find(
    (b) => b.code.toLowerCase() === scanCode.trim().toLowerCase() || b.ean13 === scanCode.trim() || b.originalEan13 === scanCode.trim()
  );
  const scannedProduct = scannedBatch ? store.products.find((p) => p.id === scannedBatch.product_id) : null;
  const scannedLine = scannedProduct ? store.productLines.find((l) => l.id === scannedProduct.line_id) : null;

  function handleScanInput(value) {
    setScanCode(value);
    setScanError("");
    const trimmed = value.trim();
    const match = packableBatches.find(
      (b) => b.code.toLowerCase() === trimmed.toLowerCase() || b.ean13 === trimmed || b.originalEan13 === trimmed
    );
    if (match) {
      setBatchId(match.id);
      setPackQty(Math.min(10, match.remaining));
    } else if (trimmed.length >= 5 && !match) {
      // Only warn once the input looks "complete" (lot codes like 130-003,
      // or a full 13-digit EAN-13) rather than while still mid-typing.
      setScanError("No sealed, inspected batch matches that code.");
      setBatchId("");
    } else {
      setBatchId("");
    }
  }

  function updatePicker(cartonId, patchObj) {
    setPickerByCarton((p) => ({ ...p, [cartonId]: { ...p[cartonId], ...patchObj } }));
  }

  function openPhoneScan(cartonId) {
    setPhoneScanFor(cartonId);
    setPhoneStep("ask");
    setPhonePicker({});
  }
  function closePhoneScan() {
    setPhoneScanFor(null);
    setPhoneStep("ask");
    setPhonePicker({});
  }

  /* A dispatch-side scan resolves against carton codes or the carton's
     EAN-13 barcode (whichever the camera or manual entry produced). Only
     Sealed/Reserved cartons can go through the dispatch flow; anything
     else (already Dispatched, or an unrecognized code) surfaces a clear
     error instead of silently doing nothing. */
  function handleDispatchScan(value) {
    setShowDispatchScanner(false);
    const trimmed = value.trim();
    const match = store.cartons.find((c) => c.code.toLowerCase() === trimmed.toLowerCase() || c.ean13 === trimmed);
    if (!match) {
      setDispatchScanError(`No carton found for code "${value}".`);
      return;
    }
    if (trimmed.toUpperCase().startsWith("CTN-")) {
      setDispatchScanError("");
      setViewingCarton(normalizeCarton(match, store));
      return;
    }
    if (!["Sealed", "Packed", "Reserved"].includes(match.status)) {
      setDispatchScanError(`Box ${match.code} is already ${match.status.toLowerCase()} — nothing to do.`);
      return;
    }
    setDispatchScanError("");
    openPhoneScan(match.id);
  }

  return (
    <div className="orders-page module-page">
      <div className="module-page-title" style={{ fontSize: 24, fontWeight: 800, marginBottom: 4 }}>Orders</div><div className="module-page-description" style={{fontSize:13,color:SLATE}}>Pack finished goods into cartons, reserve them for destinations, and track every dispatch.</div><div className="module-page-helper" style={{fontSize:11.5,color:SLATE,marginTop:3,marginBottom:16}}>Each carton remains traceable by SKU, production batch, warehouse, and destination.</div>
      <div className="orders-workflow-tabs" role="tablist" aria-label="Orders workflow" style={{display:"flex",gap:4,borderBottom:`1px solid ${LINE}`,marginBottom:18,overflowX:"auto"}}>{[["create","Create Carton"],["packed","Packed Cartons"],["dispatch","Dispatch"],["history","Carton History"]].map(([key,label])=><button className={ordersTab===key?"is-active":""} key={key} role="tab" aria-selected={ordersTab===key} onClick={()=>setOrdersTab(key)} style={{border:0,borderBottom:ordersTab===key?`3px solid ${BLUE}`:"3px solid transparent",background:"none",padding:"9px 14px",fontFamily:SANS,fontSize:12,fontWeight:ordersTab===key?800:600,color:ordersTab===key?BLUE:SLATE,whiteSpace:"nowrap",cursor:"pointer"}}>{label}</button>)}</div>
      {ordersTab==="create"&&!(store.finishedGoodsRecords||[]).some(r=>r.status==="Available for Packing"&&Number(r.quantity)>0)&&<div style={{padding:"10px 12px",marginBottom:12,border:`1px solid ${LINE}`,borderRadius:7,color:SLATE,fontSize:12}}>No finished goods are available for packing.</div>}
      {ordersTab==="create"&&<CartonPackingPanel
        store={store}
        onSeal={onSealCarton}
        setTab={setTab}
        onViewCarton={(code)=>setViewingCarton(store.cartons.find(c=>c.code===code))}
        onPrintLabel={(code)=>{const c=store.cartons.find(x=>x.code===code);if(c){setLabelOpen(o=>({...o,[c.id]:true}));setOrdersTab("packed");}}}
        ui={{ Card, Button, Field, inputStyle, BarcodeScannerModal, isValidEan13, colors: { BLUE, GREEN, AMBER, RED, SLATE, LINE } }}
      />}
      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 20, marginTop: 20, marginBottom: 20 }}>
        <Card style={{ display: "none" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 13 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Pack a carton</div>
            <div style={{ display: "flex", border: `1px solid ${LINE}`, borderRadius: 6, overflow: "hidden" }}>
              <button
                onClick={() => { setPackMode("scan"); setBatchId(""); setScanCode(""); setScanError(""); }}
                style={{ padding: "5px 10px", fontSize: 11, fontWeight: 600, fontFamily: SANS, border: "none", cursor: "pointer", background: packMode === "scan" ? BLUE : "#fff", color: packMode === "scan" ? "#fff" : SLATE }}
              >
                📷 Scan
              </button>
              <button
                onClick={() => { setPackMode("dropdown"); setBatchId(""); setScanCode(""); setScanError(""); }}
                style={{ padding: "5px 10px", fontSize: 11, fontWeight: 600, fontFamily: SANS, border: "none", cursor: "pointer", background: packMode === "dropdown" ? BLUE : "#fff", color: packMode === "dropdown" ? "#fff" : SLATE, borderLeft: `1px solid ${LINE}` }}
              >
                List
              </button>
            </div>
          </div>

          {packMode === "scan" ? (
            <>
              <Button
                kind="primary"
                onClick={() => setShowPackScanner(true)}
                style={{ width: "100%", marginBottom: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
              >
                📷 Open camera to scan barcode
              </Button>
              <Field label="Or type the lot code / barcode number">
                <input
                  value={scanCode}
                  onChange={(e) => handleScanInput(e.target.value)}
                  placeholder="e.g. 130-003 or 8908030723031"
                  style={{ ...inputStyle, fontFamily: "monospace", fontSize: 15, letterSpacing: 0.5, borderColor: scanError ? RED : scannedBatch ? GREEN : LINE }}
                />
              </Field>
              {scanError && <div style={{ fontSize: 11.5, color: RED, marginTop: -8, marginBottom: 13 }}>{scanError}</div>}
              {scannedBatch && (
                <div style={{ background: "#E9F7EF", border: `1px solid ${GREEN}44`, borderRadius: 7, padding: "10px 12px", marginBottom: 13, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontSize: 10.5, color: GREEN, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4 }}>✓ Match found</div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{scannedLine?.name} — {scannedProduct?.flavour} · {scannedProduct?.size}</div>
                    <div style={{ fontSize: 11, color: SLATE, marginTop: 1 }}>Lot {scannedBatch.code} · {scannedBatch.remaining} available</div>
                  </div>
                </div>
              )}
              {!scanCode && (
                <div style={{ fontSize: 11, color: SLATE, marginBottom: 13 }}>
                  Scan the barcode printed on the sealed batch, or type its lot code. Try one of: {packableBatches.slice(0, 3).map((b) => b.code).join(", ") || "no batches ready yet"}.
                </div>
              )}
            </>
          ) : (
            <Field label="Ready batch (oldest lots listed first — FIFO)">
              <select value={batchId} onChange={(e) => { setBatchId(e.target.value); setPackQty(1); }} style={inputStyle}>
                <option value="">Select…</option>
                {groupByLine(store.productLines, store.products).flatMap(({ line, flavourGroups }) =>
                  flavourGroups
                    .map((g) => {
                      const groupBatches = packableBatches
                        .filter((b) => g.sizes.some((p) => p.id === b.product_id))
                        .map((b) => ({ batch: b, product: g.sizes.find((p) => p.id === b.product_id) }));
                      return { key: line.id + g.flavour, label: `${line.name} — ${g.flavour}`, groupBatches };
                    })
                    .filter((g) => g.groupBatches.length > 0)
                    .map((g) => (
                      <optgroup key={g.key} label={g.label}>
                        {g.groupBatches.map(({ batch, product }) => (
                          <option key={batch.id} value={batch.id}>{product.size} — {batch.code} ({batch.remaining} avail.)</option>
                        ))}
                      </optgroup>
                    ))
                )}
              </select>
            </Field>
          )}

          {packableBatches.length === 0 && (
            <div style={{ fontSize: 11.5, color: SLATE, marginBottom: 13 }}>
              No batches ready — a batch must be Sealed <b>and</b> pass finished-goods inspection in Production before it can be packed.
            </div>
          )}
          <Field label="Quantity">
            <input
              type="number"
              min={1}
              max={selectedBatch?.remaining || 1}
              value={packQty}
              onChange={(e) => setPackQty(Math.min(Number(e.target.value) || 0, selectedBatch?.remaining || 0))}
              style={inputStyle}
              disabled={packMode === "scan" && !scannedBatch}
            />
          </Field>
          {selectedBatch && <div style={{ fontSize: 11, color: SLATE, marginTop: -6, marginBottom: 13 }}>{selectedBatch.remaining} available in this lot</div>}
          <Field label="Warehouse">
            {store.warehouses.filter((w) => w.status === "ACTIVE").length === 0 ? (
              <div style={{ ...inputStyle, color: SLATE, background: PAPER }}>
                No active warehouses registered yet
              </div>
            ) : (
              <select value={packWarehouseId} onChange={(e) => setPackWarehouseId(e.target.value)} style={inputStyle}>
                <option value="">Select a warehouse…</option>
                {store.warehouses.filter((w) => w.status === "ACTIVE").map((w) => <option key={w.id} value={w.id}>{w.name}{w.pincode ? ` — ${w.pincode}` : ""}</option>)}
              </select>
            )}
            {store.warehouses.filter((w) => w.status === "ACTIVE").length === 0 && (
              <div style={{ fontSize: 11, color: SLATE, marginTop: 6 }}>
                Register one first in{" "}
                <button onClick={() => setTab("warehouses")} style={{ border: "none", background: "none", color: BLUE, cursor: "pointer", padding: 0, fontFamily: SANS, fontSize: 11, textDecoration: "underline" }}>
                  Warehouses
                </button>.
              </div>
            )}
          </Field>
          <Button
            kind="primary"
            disabled={!batchId || packQty < 1}
            onClick={() => {
              onPackCarton(batchId, packQty, packWarehouseId);
              setBatchId(""); setPackWarehouseId(""); setScanCode(""); setScanError("");
            }}
          >
            {packMode === "scan" ? "Add to carton →" : "Seal carton"}
          </Button>
          <div style={{ fontSize: 11, color: SLATE, marginTop: 10 }}>
            {packMode === "scan"
              ? "Scan resolves the lot, you confirm quantity, then this seals one physical carton — just like a checkout scan."
              : "This creates one physical carton with its own label, ready to send out, and reduces what's left in the lot."}
          </div>
        </Card>


        {ordersTab!=="create"&&<Card>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(135px,1fr))",gap:10,marginBottom:16}}>
            {(ordersTab==="dispatch"
              ? [["Awaiting Dispatch",orderSummary.awaiting],["Planned Today",orderSummary.plannedToday],["Dispatched Today",orderSummary.dispatchedToday],["Overdue",orderSummary.overdue]]
              : ordersTab==="packed"
                ? [["Packed Cartons",orderSummary.packed],["Reserved Cartons",orderSummary.reserved],["Total Units",orderSummary.units],["Warehouses Used",orderSummary.warehouses]]
                : [["Carton Records",visibleCartons.length],["Total Units",orderSummary.units],["Warehouses Used",orderSummary.warehouses],["Destinations",new Set(visibleCartons.map(c=>normalizeCarton(c,store).reserved_destination_id).filter(Boolean)).size]]
            ).map(([label,value])=><div key={label} style={{padding:"12px 14px",background:PAPER,border:`1px solid ${LINE}`,borderRadius:7}}><div style={{fontSize:10.5,color:SLATE,fontWeight:700}}>{label}</div><div style={{fontSize:20,fontWeight:800,marginTop:3}}>{value}</div></div>)}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 13, gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{ordersTab==="packed"?"Packed Cartons":ordersTab==="dispatch"?"Awaiting Dispatch":"Carton History"} ({visibleCartons.length})</div>
            <Button
              kind="primary"
              onClick={() => { setDispatchScanError(""); setShowDispatchScanner(true); }}
              style={{ display: "flex", alignItems: "center", gap: 6 }}
            >
              📷 Scan carton
            </Button>
          </div>
          {ordersTab==="dispatch"&&<div style={{fontSize:11.5,color:SLATE,marginBottom:10}}>Scan or enter an internal <b>CTN-</b> carton code. Retail EAN-13 product barcodes are used only while packing.</div>}
          <div style={{display:"grid",gridTemplateColumns:"minmax(220px,2fr) repeat(4,minmax(130px,1fr))",gap:8,marginBottom:12,overflowX:"auto"}}>
            <input value={cartonSearch} onChange={(e) => setCartonSearch(e.target.value)} placeholder={ordersTab==="dispatch"?"Enter carton code or search reserved cartons":"Search carton, destination, warehouse, product, SKU, batch, or tracking"} style={inputStyle} />
            <select value={cartonWarehouseFilter} onChange={e=>setCartonWarehouseFilter(e.target.value)} style={inputStyle}><option value="">All warehouses</option>{store.warehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
            <select value={cartonStatusFilter} onChange={e=>setCartonStatusFilter(e.target.value)} style={inputStyle}><option value="">All statuses</option>{(ordersTab==="packed"?["Packed","Reserved"]:ordersTab==="dispatch"?["Reserved"]:["Packed","Reserved","Dispatched","In Transit","Delivered","Returned","Cancelled"]).map(s=><option key={s}>{s}</option>)}</select>
            {ordersTab==="history"&&<select value={cartonDestinationFilter} onChange={e=>setCartonDestinationFilter(e.target.value)} style={inputStyle}><option value="">All destinations</option>{orderDestinations.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>}
            <select value={cartonSort} onChange={e=>setCartonSort(e.target.value)} style={inputStyle}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
          </div>
          {dispatchScanError && (
            <div style={{ fontSize: 11.5, color: RED, background: "#FAE6E3", border: `1px solid ${RED}44`, borderRadius: 6, padding: "8px 10px", marginBottom: 12 }}>
              {dispatchScanError}
            </div>
          )}
          {visibleCartons.length === 0 && <div style={{ color: SLATE, fontSize: 13,padding:"28px 8px",textAlign:"center" }}>{ordersTab==="packed"?"No packed cartons yet.":ordersTab==="dispatch"?"No cartons are currently awaiting dispatch.":"No carton history yet."}</div>}
          {visibleCartons.map((c) => {
            c = normalizeCarton(c, store);
            const batch = store.batches.find((b) => b.id === c.batch_id);
            const product = store.products.find((p) => p.id === batch?.product_id);
            const line = store.productLines.find((l) => l.id === product?.line_id);
            const warehouse = store.warehouses.find((w) => w.id === c.warehouse_id);
            const reservedDest = orderDestinations.find((d) => d.id === c.reserved_destination_id);
            const reservedLoc = reservedDest?.locations.find((l) => l.id === c.reserved_location_id);
            const dispatchRecord = store.dispatches.find((d) => d.carton_id === c.id);
            const historicalDestinationName = dispatchRecord?.destination_name_snapshot || reservedDest?.name;
            const historicalLocationLabel = dispatchRecord?.location_label_snapshot || reservedLoc?.label;
            const statusTone = c.status === "Packed" ? "good" : c.status === "Reserved" ? "warn" : "blue";

            const picker = pickerByCarton[c.id] || {};
            const destsInCategory = orderDestinations.filter((d) => d.category === picker.category && d.status === "Active");
            const selectedDest = orderDestinations.find((d) => d.id === picker.destinationId && d.status === "Active");
            const dispatchDraft = dispatchDetailsByCarton[c.id] || {};
            const updateDispatchDraft = (field, value) => setDispatchDetailsByCarton((all) => ({ ...all, [c.id]: { ...dispatchDraft, [field]: value } }));

            return (
              <div key={c.id} style={{ padding: "11px 0", borderBottom: `1px solid ${LINE}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{c.lines.length === 1 ? `${c.lines[0].flavourSnapshot} · ${c.lines[0].sizeSnapshot}` : `${c.totalSkuCount} SKUs`} <span style={{ color: SLATE, fontWeight: 400 }}>— {c.code}</span></div>
                    <div style={{ fontSize: 12, color: SLATE }}>
                      {c.totalUnits} units · {new Set(c.lines.map((l) => l.productionBatchId)).size} batch(es)
                      {warehouse && <> · at {warehouse.name}</>}
                      {" · "}
                      <button onClick={() => setLabelOpen((o) => ({ ...o, [c.id]: !o[c.id] }))} style={{ border: "none", background: "none", color: BLUE, fontSize: 11.5, cursor: "pointer", padding: 0, fontFamily: SANS }}>
                        {labelOpen[c.id] ? "hide label" : "Print Carton Label"}
                      </button>
                      {" · "}<button onClick={() => setViewingCarton(c)} style={{ border: "none", background: "none", color: BLUE, fontSize: 11.5, cursor: "pointer", padding: 0, fontFamily: SANS }}>View details</button>
                      {(c.status === "Packed" || c.status === "Reserved") && (
                        <>
                          {" · "}
                          <button onClick={() => openPhoneScan(c.id)} style={{ border: "none", background: "none", color: BLUE, fontSize: 11.5, cursor: "pointer", padding: 0, fontFamily: SANS }}>
                            open dispatch panel manually
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <Pill text={c.status} tone={statusTone} />
                </div>

                {labelOpen[c.id] && (
                  <div style={{ marginTop: 8, border: `1.5px solid ${INK}`, borderRadius: 6, padding: "14px", maxWidth: 320, background: "#fff" }}>
                    <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
                      <BarcodeLabel value={c.code} height={55} />
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>Box {c.code}</div>
                    <div style={{ fontSize: 12, marginTop: 2 }}>{c.totalUnits} units · {c.totalSkuCount} SKU(s)</div>
                    <div style={{ fontSize: 11.5, color: SLATE, marginTop: 4, lineHeight: 1.7 }}>
                      Batches: <b style={{ color: INK }}>{c.lines.map((l) => l.batchCodeSnapshot).join(", ")}</b>
                      <br />
                      Packed {fmtTime(c.createdAt)} by {c.packedBy || "—"}
                      {warehouse && <><br />Warehouse: {warehouse.name}{warehouse.address ? ` — ${warehouse.address}` : ""}</>}
                    </div>
                    <div style={{ marginTop: 8 }}><Button onClick={() => { onLabelPrinted(c.id); window.print(); }}>Print Carton Label</Button></div>
                  </div>
                )}

                {/* Simulated phone scan — a compact "mobile" panel, inline in the same
                    card, not a separate page. Mirrors what a warehouse worker would see
                    on their phone after scanning the carton's barcode. */}
                {phoneScanFor === c.id && (() => {
                  const pCategory = phonePicker.category;
                  const pDestsInCategory = orderDestinations.filter((d) => d.category === pCategory && d.status === "Active");
                  const pSelectedDest = orderDestinations.find((d) => d.id === phonePicker.destinationId && d.status === "Active");
                  return (
                    <div style={{ marginTop: 10, display: "flex", justifyContent: "center" }}>
                      <div style={{ width: 260, border: `2px solid ${NAVY}`, borderRadius: 22, padding: "18px 16px", background: "#fff", boxShadow: "0 8px 24px rgba(14,27,46,0.18)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                          <span style={{ fontSize: 10, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5 }}>📱 Scanner</span>
                          <button onClick={closePhoneScan} style={{ border: "none", background: "none", color: SLATE, cursor: "pointer", fontSize: 13 }}>✕</button>
                        </div>

                        <div style={{ textAlign: "center", marginBottom: 14 }}>
                          <div style={{ fontSize: 10.5, color: SLATE, marginBottom: 2 }}>Scanned carton</div>
                          <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: 0.5 }}>{c.code}</div>
                          <div style={{ fontSize: 11, color: SLATE, marginTop: 2 }}>{product?.flavour} · {product?.size}</div>
                        </div>

                        {phoneStep === "ask" && (
                          <>
                            <div style={{ fontSize: 12.5, fontWeight: 600, textAlign: "center", marginBottom: 12 }}>Is this coming back to the warehouse, or going out?</div>
                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                              <Button
                                kind="ghost"
                                onClick={() => {
                                  // "Coming back" only makes sense for a carton that had actually
                                  // left the picking stage (Reserved) — cancel its reservation.
                                  // A Sealed carton is already sitting in the warehouse.
                                  if (c.status === "Reserved") onCancelReserve(c.id);
                                  setPhoneStep("done");
                                }}
                                style={{ width: "100%" }}
                              >
                                ↩ {c.status === "Reserved" ? "Cancel — keep in warehouse" : "Already in warehouse"}
                              </Button>
                              <Button
                                kind="primary"
                                onClick={() => setPhoneStep(c.status === "Reserved" ? "confirmDispatch" : "pick")}
                                style={{ width: "100%" }}
                              >
                                🚚 Going out for dispatch
                              </Button>
                            </div>
                          </>
                        )}

                        {phoneStep === "pick" && (
                          <>
                            <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 8 }}>Where's it going?</div>
                            <select
                              value={pCategory || ""}
                              onChange={(e) => setPhonePicker({ category: e.target.value, destinationId: "", locationId: "" })}
                              style={{ ...inputStyle, marginBottom: 6, fontSize: 12 }}
                            >
                              <option value="">Category…</option>
                              {DESTINATION_CATEGORIES.map((cat) => <option key={cat.key} value={cat.key}>{cat.key}</option>)}
                            </select>
                            <select
                              value={phonePicker.destinationId || ""}
                              onChange={(e) => setPhonePicker((p) => ({ ...p, destinationId: e.target.value, locationId: "" }))}
                              style={{ ...inputStyle, marginBottom: 6, fontSize: 12 }}
                              disabled={!pCategory}
                            >
                              <option value="">{pCategory ? "Destination…" : "Pick category first"}</option>
                              {pDestsInCategory.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                            </select>
                            <select
                              value={phonePicker.locationId || ""}
                              onChange={(e) => setPhonePicker((p) => ({ ...p, locationId: e.target.value }))}
                              style={{ ...inputStyle, marginBottom: 10, fontSize: 12 }}
                              disabled={!pSelectedDest}
                            >
                              <option value="">{pSelectedDest ? "Location…" : "Pick destination first"}</option>
                              {pSelectedDest?.locations.filter((l) => l.status === "Active").map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                            </select>
                            {pCategory && pDestsInCategory.length === 0 && (
                              <div style={{ fontSize: 10.5, color: SLATE, marginBottom: 8 }}>No {pCategory} destinations yet — add one in Destinations first.</div>
                            )}
                            <div style={{ display: "flex", gap: 6 }}>
                              <Button kind="ghost" onClick={() => setPhoneStep("ask")} style={{ flex: 1 }}>Back</Button>
                              <Button
                                kind="primary"
                                disabled={!phonePicker.destinationId || !phonePicker.locationId}
                                style={{ flex: 1 }}
                                onClick={() => {
                                  onReserve(c.id, phonePicker.destinationId, phonePicker.locationId);
                                  setPhoneStep("done");
                                }}
                              >
                                Confirm
                              </Button>
                            </div>
                          </>
                        )}

                        {/* Carton was already Reserved before this scan — the destination is
                            already fixed, so this scan is a verification step, not a re-pick. */}
                        {phoneStep === "confirmDispatch" && (
                          <>
                            <div style={{ fontSize: 12, color: SLATE, textAlign: "center", marginBottom: 4 }}>Already reserved for</div>
                            <div style={{ fontSize: 14, fontWeight: 700, textAlign: "center", marginBottom: 14 }}>
                              {historicalDestinationName}{historicalLocationLabel ? <><br /><span style={{ fontSize: 12, fontWeight: 500, color: SLATE }}>{historicalLocationLabel}</span></> : ""}
                            </div>
                            <div style={{ display: "flex", gap: 6 }}>
                              <Button kind="ghost" onClick={() => setPhoneStep("ask")} style={{ flex: 1 }}>Back</Button>
                              <Button kind="primary" style={{ flex: 1 }} onClick={() => { onDispatch(c.id); setPhoneStep("done"); }}>
                                ✓ Verify & dispatch
                              </Button>
                            </div>
                          </>
                        )}

                        {phoneStep === "done" && (
                          <div style={{ textAlign: "center" }}>
                            <div style={{ fontSize: 26, marginBottom: 6 }}>✓</div>
                            <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 12 }}>Logged to Accountability</div>
                            <Button kind="ghost" onClick={closePhoneScan} style={{ width: "100%" }}>Done</Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {c.status === "Packed" && (
                  <div style={{ marginTop: 9, border: `1px solid ${LINE}`, borderRadius: 6, padding: 10, background: "#FAFBFC" }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 8 }}>Reserve for dispatch</div>
                    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap: 6, marginBottom: 8 }}>
                      <select
                        value={picker.category || ""}
                        onChange={(e) => updatePicker(c.id, { category: e.target.value, destinationId: "", locationId: "" })}
                        style={inputStyle}
                      >
                        <option value="">Category…</option>
                        {DESTINATION_CATEGORIES.map((cat) => <option key={cat.key} value={cat.key}>{cat.key}</option>)}
                      </select>
                      <select
                        value={picker.destinationId || ""}
                        onChange={(e) => updatePicker(c.id, { destinationId: e.target.value, locationId: "" })}
                        style={inputStyle}
                        disabled={!picker.category}
                      >
                        <option value="">{picker.category ? "Destination…" : "Pick category first"}</option>
                        {destsInCategory.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                      <select
                        value={picker.locationId || ""}
                        onChange={(e) => updatePicker(c.id, { locationId: e.target.value })}
                        style={inputStyle}
                        disabled={!selectedDest}
                      >
                        <option value="">{selectedDest ? "Location…" : "Pick destination first"}</option>
                        {selectedDest?.locations.filter((l) => l.status === "Active").map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                      </select>
                    </div>
                    {picker.category && destsInCategory.length === 0 && (
                      <div style={{ fontSize: 11, color: SLATE, marginBottom: 8 }}>
                        No {picker.category} destinations yet —{" "}
                        <button onClick={() => setTab("destinations")} style={{ border: "none", background: "none", color: BLUE, cursor: "pointer", padding: 0, fontFamily: SANS, fontSize: 11, textDecoration: "underline" }}>
                          add one
                        </button>.
                      </div>
                    )}
                    <Button
                      kind="primary"
                      disabled={!picker.destinationId || !picker.locationId}
                      onClick={() => { onReserve(c.id, picker.destinationId, picker.locationId); setPickerByCarton((p) => ({ ...p, [c.id]: {} })); }}
                    >
                      Reserve
                    </Button>
                  </div>
                )}

                {c.status === "Reserved" && (
                  <div style={{ marginTop: 9 }}>
                    <div style={{ fontSize: 12, color: SLATE, marginBottom: 7 }}>
                      Picked and reserved for <b style={{ color: INK }}>{historicalDestinationName}</b>{historicalLocationLabel ? <> — <b style={{ color: INK }}>{historicalLocationLabel}</b></> : ""} — verify the physical carton matches this label, then dispatch.
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap: 6, marginBottom: 8 }}>
                      <input placeholder="Transport provider" value={dispatchDraft.transportProvider || ""} onChange={(e) => updateDispatchDraft("transportProvider", e.target.value)} style={inputStyle} />
                      <input placeholder="Tracking / LR number" value={dispatchDraft.trackingNumber || ""} onChange={(e) => updateDispatchDraft("trackingNumber", e.target.value)} style={inputStyle} />
                      <input placeholder="Vehicle number (optional)" value={dispatchDraft.vehicleNumber || ""} onChange={(e) => updateDispatchDraft("vehicleNumber", e.target.value)} style={inputStyle} />
                      <input placeholder="Driver name (optional)" value={dispatchDraft.driverName || ""} onChange={(e) => updateDispatchDraft("driverName", e.target.value)} style={inputStyle} />
                      <input placeholder="Driver phone (optional)" value={dispatchDraft.driverPhone || ""} onChange={(e) => updateDispatchDraft("driverPhone", e.target.value)} style={inputStyle} />
                      <input placeholder="Dispatch notes" value={dispatchDraft.dispatchNotes || ""} onChange={(e) => updateDispatchDraft("dispatchNotes", e.target.value)} style={inputStyle} />
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <Button kind="primary" onClick={() => onDispatch(c.id, dispatchDraft)}>✓ Verify & dispatch</Button>
                      <Button kind="ghost" onClick={() => onCancelReserve(c.id)}>Cancel reservation</Button>
                    </div>
                  </div>
                )}

                {c.status === "Dispatched" && (
                  <div style={{ marginTop: 9 }}>
                    <div style={{ fontSize: 12, color: SLATE, marginBottom: 6 }}>
                      Dispatched to <b style={{ color: INK }}>{historicalDestinationName}</b>{historicalLocationLabel ? <> — {historicalLocationLabel}</> : ""}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}><Button kind="primary" onClick={() => onAdvanceStatus(c.id, "In Transit")}>Mark in transit</Button><Button kind="ghost" onClick={() => onReturn(c.id)}>↩ Mark returned</Button></div>
                    <div style={{ fontSize: 11, color: SLATE, marginTop: 6 }}>Use this only if the carton physically comes back unopened to the warehouse.</div>
                  </div>
                )}
                {c.status === "In Transit" && <div style={{ marginTop: 9, display: "flex", gap: 6 }}><Button kind="primary" onClick={() => onAdvanceStatus(c.id, "Delivered")}>Mark delivered</Button><Button onClick={() => onReturn(c.id)}>Mark returned</Button></div>}
                {["Delivered", "Returned", "Cancelled"].includes(c.status) && <div style={{ marginTop: 9, fontSize: 12, color: SLATE }}>Final status: <b>{c.status}</b></div>}
              </div>
            );
          })}
        </Card>}
      </div>

      {showPackScanner && (
        <BarcodeScannerModal
          title="Scan batch barcode"
          hint="Scan the barcode on the sealed batch to pack it into a carton"
          onDetected={(value) => {
            setShowPackScanner(false);
            handleScanInput(value);
          }}
          onClose={() => setShowPackScanner(false)}
        />
      )}

      {showDispatchScanner && (
        <BarcodeScannerModal
          title="Scan carton barcode"
          hint="Scan the barcode on the carton to dispatch or return it"
          onDetected={handleDispatchScan}
          onClose={() => setShowDispatchScanner(false)}
        />
      )}
      {viewingCarton && <CartonDetails carton={normalizeCarton(store.cartons.find((c) => c.id === viewingCarton.id) || viewingCarton, store)} store={store} onClose={() => setViewingCarton(null)} ui={{ Modal, Pill, colors: { BLUE, SLATE, LINE } }} />}
    </div>
  );
}

/* ============================================================
   DESTINATIONS — categorized registry (Corporate Office,
   Exhibition, Sample, Local Store, E-commerce). Each destination
   is a company/entity that can hold multiple physical locations,
   added either at creation or afterwards.
   ============================================================ */
function Destinations({ store, onAddDestination, onAddLocation }) {
  const isMobile = useIsMobile();
  const [category, setCategory] = useState(DESTINATION_CATEGORIES[0].key);
  const [name, setName] = useState("");
  const [locLabel, setLocLabel] = useState("");
  const [address, setAddress] = useState("");
  const [pincode, setPincode] = useState("");

  const [addLocFor, setAddLocFor] = useState(null); // destination id currently adding a location to
  const [newLocLabel, setNewLocLabel] = useState("");
  const [newLocAddress, setNewLocAddress] = useState("");
  const [newLocPincode, setNewLocPincode] = useState("");

  function submitNewLocation(destId) {
    if (!newLocLabel.trim()) return;
    onAddLocation(destId, newLocLabel, newLocAddress, newLocPincode);
    setAddLocFor(null);
    setNewLocLabel("");
    setNewLocAddress("");
    setNewLocPincode("");
  }

  return (
    <div>
      <div style={{ fontSize: 24, fontWeight: 800, marginBottom: 4 }}>Destinations</div>
      <div style={{ fontSize: 13, color: SLATE, marginBottom: 16 }}>Every place a carton can be dispatched to — grouped by category, each with one or more exact locations.</div>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "360px 1fr", gap: 20 }}>
        <Card>
          <div style={{ fontWeight: 700, marginBottom: 13, fontSize: 14 }}>New destination</div>
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(e.target.value)} style={inputStyle}>
              {DESTINATION_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.key}</option>)}
            </select>
            <div style={{ fontSize: 11, color: SLATE, marginTop: 5 }}>{DESTINATION_CATEGORIES.find((c) => c.key === category)?.hint}</div>
          </Field>
          <Field label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Google, Wellness Expo Mumbai, Amazon" style={inputStyle} />
          </Field>
          <Field label="First location label">
            <input value={locLabel} onChange={(e) => setLocLabel(e.target.value)} placeholder="e.g. Bangalore Office, Main Hall" style={inputStyle} />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Address (optional)">
              <input value={address} onChange={(e) => setAddress(e.target.value)} style={inputStyle} />
            </Field>
            <Field label="Pincode (optional)">
              <input value={pincode} onChange={(e) => setPincode(e.target.value)} style={inputStyle} />
            </Field>
          </div>
          <Button
            kind="primary"
            disabled={!name.trim() || !locLabel.trim()}
            onClick={() => { onAddDestination(category, name, locLabel, address, pincode); setName(""); setLocLabel(""); setAddress(""); setPincode(""); }}
          >
            Add destination
          </Button>
          <div style={{ fontSize: 11, color: SLATE, marginTop: 10 }}>
            You can add more locations under this destination afterwards (e.g. add "Mumbai Office" under Google later).
          </div>
        </Card>

        <div>
          {DESTINATION_CATEGORIES.map((cat) => {
            const inCategory = store.destinations.filter((d) => d.category === cat.key);
            if (inCategory.length === 0) return null;
            return (
              <Card key={cat.key} style={{ marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{cat.key}</div>
                  <Pill text={`${inCategory.length}`} tone="blue" />
                </div>
                {inCategory.map((d) => (
                  <div key={d.id} style={{ border: `1px solid ${LINE}`, borderRadius: 6, padding: "10px 12px", marginBottom: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>{d.name}</div>
                      <button
                        onClick={() => setAddLocFor(addLocFor === d.id ? null : d.id)}
                        style={{ border: "none", background: "none", color: BLUE, fontSize: 11.5, cursor: "pointer", fontFamily: SANS, fontWeight: 600 }}
                      >
                        {addLocFor === d.id ? "cancel" : "+ add location"}
                      </button>
                    </div>
                    {d.locations.map((l) => (
                      <div key={l.id} style={{ fontSize: 12, color: SLATE, padding: "4px 0", borderTop: `1px solid ${LINE}` }}>
                        <b style={{ color: INK }}>{l.label}</b>
                        {l.address && <> · {l.address}</>}
                        {l.pincode && <> · {l.pincode}</>}
                      </div>
                    ))}
                    {addLocFor === d.id && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px dashed ${LINE}` }}>
                        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 90px", gap: 6, marginBottom: 6 }}>
                          <input placeholder="Location label" value={newLocLabel} onChange={(e) => setNewLocLabel(e.target.value)} style={inputStyle} />
                          <input placeholder="Address (optional)" value={newLocAddress} onChange={(e) => setNewLocAddress(e.target.value)} style={inputStyle} />
                          <input placeholder="Pincode" value={newLocPincode} onChange={(e) => setNewLocPincode(e.target.value)} style={inputStyle} />
                        </div>
                        <Button kind="primary" disabled={!newLocLabel.trim()} onClick={() => submitNewLocation(d.id)}>Add location</Button>
                      </div>
                    )}
                  </div>
                ))}
              </Card>
            );
          })}
          {store.destinations.length === 0 && (
            <Card>
              <div style={{ fontSize: 13, color: SLATE, textAlign: "center", padding: "20px 0" }}>No destinations yet — add one on the left.</div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   WAREHOUSES — the physical registry of finished-goods storage
   locations. Full operational detail so "who runs this place" is
   always on record, and packing a carton just picks from here.
   ============================================================ */
/* Fixed warehouse types and statuses — kept as constants (not
   user-editable) for the same reason DESTINATION_CATEGORIES is, so
   reporting and filtering stay clean and comparable. */
const WAREHOUSE_TYPES = [
  { key: "FINISHED_GOODS", label: "Finished Goods" },
  { key: "RAW_MATERIALS", label: "Raw Materials" },
  { key: "PACKAGING", label: "Packaging" },
  { key: "RETURNS", label: "Returns" },
  { key: "DISTRIBUTION_CENTER", label: "Distribution Center" },
  { key: "OTHER", label: "Other" },
];
const WAREHOUSE_STATUSES = [
  { key: "ACTIVE", label: "Active", tone: "good" },
  { key: "INACTIVE", label: "Inactive", tone: "default" },
  { key: "UNDER_MAINTENANCE", label: "Under Maintenance", tone: "warn" },
];
function warehouseTypeLabel(key) {
  return WAREHOUSE_TYPES.find((t) => t.key === key)?.label || key || "—";
}
function warehouseStatusMeta(key) {
  return WAREHOUSE_STATUSES.find((s) => s.key === key) || WAREHOUSE_STATUSES[0];
}
/* Simple India-style 6-digit pincode check — matches the pincode format
   already used elsewhere in this app's destination/warehouse fields. */
function isValidPincode(pincode) {
  return /^\d{6}$/.test(String(pincode || "").trim());
}
function isValidPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 13;
}
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}
/* Auto-generates a warehouse code like WH-PNV-01 from name/city, avoiding
   collision with any code already in use. Editable afterward by the user —
   this is just a starting suggestion, not enforced. */
function suggestWarehouseCode(city, existingCodes) {
  const cityPart = String(city || "").trim().replace(/[^a-zA-Z]/g, "").slice(0, 3).toUpperCase() || "WH";
  for (let n = 1; n <= 99; n++) {
    const candidate = `WH-${cityPart}-${String(n).padStart(2, "0")}`;
    if (!existingCodes.includes(candidate)) return candidate;
  }
  return `WH-${cityPart}-${uid("").slice(1, 5)}`;
}

/* ============================================================
   WAREHOUSE STATUS BADGE — small reusable pill, colour is never
   the only signal (label text always says the status too).
   ============================================================ */
function WarehouseStatusBadge({ status }) {
  const meta = warehouseStatusMeta(status);
  return <Pill text={meta.label} tone={meta.tone} />;
}

/* ============================================================
   CAPACITY PROGRESS — horizontal utilisation bar. Handles zero
   total capacity safely (shows an empty track, not a divide-by-
   zero glitch), and colour-codes by how full the warehouse is —
   again backed by the numeric % text, not colour alone.
   ============================================================ */
function CapacityProgress({ used, total }) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const barColor = pct >= 90 ? RED : pct >= 70 ? AMBER : GREEN;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: SLATE, marginBottom: 4 }}>
        <span>{total > 0 ? `${used.toLocaleString()} / ${total.toLocaleString()} units` : "No capacity set"}</span>
        <span style={{ fontWeight: 700, color: total > 0 ? INK : SLATE }}>{total > 0 ? `${pct}%` : "—"}</span>
      </div>
      <div style={{ height: 6, borderRadius: 99, background: LINE, overflow: "hidden" }}>
        {total > 0 && <div style={{ height: "100%", width: `${pct}%`, background: barColor, borderRadius: 99 }} />}
      </div>
    </div>
  );
}

/* ============================================================
   WAREHOUSE SUMMARY CARDS — four at-a-glance stats, always
   derived live from store.warehouses (never hardcoded).
   ============================================================ */
function WarehouseSummaryCards({ warehouses, isMobile }) {
  const total = warehouses.length;
  const active = warehouses.filter((w) => w.status === "ACTIVE").length;
  const totalCapacity = warehouses.reduce((a, w) => a + (w.totalCapacity || 0), 0);
  const totalUsed = warehouses.reduce((a, w) => a + (w.usedCapacity || 0), 0);
  const avgUtilisation = totalCapacity > 0 ? Math.round((totalUsed / totalCapacity) * 100) : 0;

  const cards = [
    { label: "Total Warehouses", value: total, sub: total === 1 ? "1 location" : `${total} locations`, icon: "box" },
    { label: "Active Warehouses", value: active, sub: total > 0 ? `${total - active} inactive/maintenance` : "—", icon: "layers" },
    { label: "Total Capacity", value: totalCapacity.toLocaleString(), sub: "units across all sites", icon: "truck" },
    { label: "Average Utilisation", value: totalCapacity > 0 ? `${avgUtilisation}%` : "—", sub: totalCapacity > 0 ? "of total capacity used" : "no capacity set yet", icon: "clipboard" },
  ];

  return (
    <div className="warehouse-summary-grid" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
      {cards.map((c) => (
        <Card className="warehouse-summary-card" key={c.label} style={{ padding: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: SLATE, marginBottom: 8 }}>
            <Icon name={c.icon} size={14} />
            <span style={{ fontSize: 10.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{c.label}</span>
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: INK, lineHeight: 1 }}>{c.value}</div>
          <div style={{ fontSize: 10.5, color: SLATE, marginTop: 4 }}>{c.sub}</div>
        </Card>
      ))}
    </div>
  );
}

/* ============================================================
   WAREHOUSE FORM — add/edit, grouped into the sections from the
   spec. Shared between "Add Warehouse" and "Edit Warehouse" via
   an `editing` prop; null means add-mode.
   ============================================================ */
/* ============================================================
   DISCARD CHANGES DIALOG — shown when closing the drawer with
   unsaved edits, via backdrop click, close icon, Cancel, or Escape.
   ============================================================ */
function DiscardChangesDialog({ onKeepEditing, onDiscard }) {
  return (
    <Modal title="Discard unsaved changes?" onClose={onKeepEditing} width={400}>
      <div style={{ fontSize: 13, color: SLATE, marginBottom: 20, lineHeight: 1.6 }}>
        The information you entered will be lost.
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button kind="ghost" onClick={onKeepEditing}>Keep Editing</Button>
        <Button kind="danger" onClick={onDiscard}>Discard Changes</Button>
      </div>
    </Modal>
  );
}

/* ============================================================
   WAREHOUSE DRAWER — right-side sliding panel hosting WarehouseForm
   for both Add and Edit. Sticky header + sticky footer, its own
   internal scroll, Escape to close, backdrop click to close, focus
   trapped inside while open, and unsaved-changes protection on any
   close attempt once the form has actually been touched.
   ============================================================ */
function WarehouseDrawer({ editing, warehouses, onSubmit, onClose, tier }) {
  const drawerRef = useRef(null);
  const submitRef = useRef(null);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [formState, setFormState] = useState({ isValid: false, submitting: false });

  const width = tier === "mobile" ? "100%" : tier === "tablet" ? "78vw" : 560;

  function requestClose() {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key !== "Escape") return;
      // If the discard-confirmation is already open, let its own Modal
      // handle Escape (closes just that dialog, via "Keep Editing").
      if (confirmDiscard) return;
      requestClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    drawerRef.current?.focus();
    return () => document.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmDiscard, dirty]);

  // Simple focus trap: Tab/Shift+Tab cycles within the drawer only.
  function handleTabKey(e) {
    if (e.key !== "Tab" || !drawerRef.current) return;
    const focusable = drawerRef.current.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <>
      <div
        style={{ position: "fixed", inset: 0, background: "rgba(14,27,46,0.45)", zIndex: 150 }}
        onClick={requestClose}
      />
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={editing ? "Edit Warehouse" : "Add Warehouse"}
        tabIndex={-1}
        onKeyDown={handleTabKey}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "fixed", top: 0, right: 0, bottom: 0, width, maxWidth: "100%",
          background: "#fff", zIndex: 151, boxShadow: "-8px 0 32px rgba(14,27,46,0.25)",
          display: "flex", flexDirection: "column", outline: "none",
        }}
      >
        {/* Sticky header */}
        <div style={{ padding: "18px 22px", borderBottom: `1px solid ${LINE}`, flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>{editing ? "Edit Warehouse" : "Add Warehouse"}</div>
            <div style={{ fontSize: 12, color: SLATE, marginTop: 3 }}>
              {editing ? "Update this warehouse's details." : "Register a new warehouse location and its operating details."}
            </div>
          </div>
          <button onClick={requestClose} aria-label="Close drawer" style={{ border: "none", background: "none", cursor: "pointer", color: SLATE, padding: 4, flexShrink: 0 }}>
            <Icon name="x" size={18} />
          </button>
        </div>

        {/* Scrollable form content */}
        <div style={{ flex: 1, overflowY: "auto", padding: 22 }}>
          <WarehouseForm
            editing={editing}
            warehouses={warehouses}
            tier={tier}
            embedded
            onDirtyChange={setDirty}
            onStateChange={setFormState}
            submitRef={submitRef}
            onSubmit={onSubmit}
          />
        </div>

        {/* Sticky footer — the form content above scrolls, this never moves */}
        <div style={{ padding: "14px 22px", borderTop: `1px solid ${LINE}`, flexShrink: 0, display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button kind="ghost" onClick={requestClose} disabled={formState.submitting}>Cancel</Button>
          <Button kind="primary" disabled={!formState.isValid || formState.submitting} onClick={() => submitRef.current?.()}>
            {formState.submitting ? (editing ? "Updating…" : "Saving…") : (editing ? "Update Warehouse" : "Add Warehouse")}
          </Button>
        </div>
      </div>

      {confirmDiscard && (
        <DiscardChangesDialog
          onKeepEditing={() => setConfirmDiscard(false)}
          onDiscard={onClose}
        />
      )}
    </>
  );
}

function emptyWarehouseForm() {
  return {
    name: "", warehouseCode: "", warehouseType: "FINISHED_GOODS", status: "ACTIVE",
    address: "", city: "", state: "", pincode: "",
    manager: "", managerPhone: "", managerEmail: "",
    totalCapacity: "", usedCapacity: "", headcount: "", rackCount: "",
    notes: "",
  };
}

function WarehouseForm({ editing, warehouses, onSubmit, onDirtyChange, onStateChange, embedded, tier, submitRef }) {
  const [form, setForm] = useState(() => (editing ? { ...editing } : emptyWarehouseForm()));
  const [touched, setTouched] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [codeAutoFilled, setCodeAutoFilled] = useState(!editing);
  const baseline = useRef(editing ? { ...editing } : emptyWarehouseForm());

  useEffect(() => {
    const initial = editing ? { ...editing } : emptyWarehouseForm();
    setForm(initial);
    baseline.current = initial;
    setTouched({});
    setCodeAutoFilled(!editing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  useEffect(() => {
    if (!onDirtyChange) return;
    const isDirty = Object.keys(form).some((k) => String(form[k] ?? "") !== String(baseline.current[k] ?? ""));
    onDirtyChange(isDirty);
  }, [form, onDirtyChange]);

  // Auto-suggest a warehouse code from name/city, but only while the user
  // hasn't started typing their own — and never overwrite in edit mode.
  useEffect(() => {
    if (!codeAutoFilled || editing) return;
    if (!form.name && !form.city) return;
    const existingCodes = warehouses.filter((w) => w.id !== editing?.id).map((w) => w.warehouseCode);
    set("warehouseCode", suggestWarehouseCode(form.city || form.name, existingCodes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.name, form.city, codeAutoFilled]);

  const otherWarehouses = warehouses.filter((w) => w.id !== editing?.id);
  const codeTaken = form.warehouseCode.trim() && otherWarehouses.some((w) => w.warehouseCode === form.warehouseCode.trim().toUpperCase());

  const errors = {
    name: !form.name.trim() ? "Warehouse name is required." : "",
    warehouseCode: !form.warehouseCode.trim() ? "Warehouse code is required." : codeTaken ? "This code is already in use." : "",
    warehouseType: !form.warehouseType ? "Warehouse type is required." : "",
    status: !form.status ? "Status is required." : "",
    address: !form.address.trim() ? "Address is required." : "",
    city: !form.city.trim() ? "City is required." : "",
    state: !form.state.trim() ? "State is required." : "",
    pincode: !isValidPincode(form.pincode) ? "Enter a valid 6-digit pincode." : "",
    manager: !form.manager.trim() ? "Manager name is required." : "",
    managerPhone: !isValidPhone(form.managerPhone) ? "Enter a valid phone number." : "",
    managerEmail: !isValidEmail(form.managerEmail) ? "Enter a valid email address." : "",
    totalCapacity: !(Number(form.totalCapacity) > 0) ? "Total capacity must be greater than zero." : "",
    usedCapacity: Number(form.usedCapacity) < 0 ? "Used capacity cannot be negative." : Number(form.usedCapacity) > Number(form.totalCapacity) ? "Used capacity cannot exceed total capacity." : "",
    headcount: Number(form.headcount) < 0 ? "Headcount cannot be negative." : "",
    rackCount: Number(form.rackCount) < 0 ? "Rack count cannot be negative." : "",
  };
  const isValid = Object.values(errors).every((e) => !e);

  function markTouched(field) {
    setTouched((t) => ({ ...t, [field]: true }));
  }
  function showError(field) {
    return touched[field] ? errors[field] : "";
  }

  async function handleSubmit() {
    if (!isValid || submitting) return;
    setSubmitting(true);
    // No real backend here — this mirrors the async shape (button shows
    // "Saving…"/"Updating…") so the interaction pattern is ready to point
    // at a real API later without a UI rewrite.
    await new Promise((r) => setTimeout(r, 250));
    onSubmit({ ...form, warehouseCode: form.warehouseCode.trim().toUpperCase() });
    setSubmitting(false);
  }

  const fieldErrorStyle = { fontSize: 11, color: RED, marginTop: 4 };
  const errInputStyle = (field) => ({ ...inputStyle, borderColor: showError(field) ? RED : LINE });
  const twoCol = tier === "mobile" ? "1fr" : "1fr 1fr";

  // Report validity/submitting up so an external (drawer) footer button
  // can reflect the same disabled/"Saving…" state as this form owns.
  useEffect(() => {
    onStateChange?.({ isValid, submitting });
  }, [isValid, submitting]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (submitRef) submitRef.current = handleSubmit;
  }); // runs every render so it always points at the latest closure

  const content = (
    <>
      {/* Section A — Basic information */}
      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10 }}>Basic information</div>
      <Field label="Warehouse name">
        <input value={form.name} onChange={(e) => set("name", e.target.value)} onBlur={() => markTouched("name")} placeholder="e.g. FG Warehouse — Panvel" style={errInputStyle("name")} />
        {showError("name") && <div style={fieldErrorStyle}>{errors.name}</div>}
      </Field>
      <Field label="Warehouse code">
        <input
          value={form.warehouseCode}
          onChange={(e) => { setCodeAutoFilled(false); set("warehouseCode", e.target.value.toUpperCase()); }}
          onBlur={() => markTouched("warehouseCode")}
          placeholder="e.g. WH-PNV-01"
          style={{ ...errInputStyle("warehouseCode"), fontFamily: "monospace", letterSpacing: 0.3 }}
        />
        {showError("warehouseCode") && <div style={fieldErrorStyle}>{errors.warehouseCode}</div>}
      </Field>
      <Field label="Warehouse type">
        <select value={form.warehouseType} onChange={(e) => set("warehouseType", e.target.value)} onBlur={() => markTouched("warehouseType")} style={errInputStyle("warehouseType")}>
          {WAREHOUSE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </Field>
      <Field label="Status">
        <select value={form.status} onChange={(e) => set("status", e.target.value)} style={inputStyle}>
          {WAREHOUSE_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </Field>

      {/* Section B — Location */}
      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, margin: "16px 0 10px" }}>Location</div>
      <Field label="Address line">
        <input value={form.address} onChange={(e) => set("address", e.target.value)} onBlur={() => markTouched("address")} placeholder="Street, area" style={errInputStyle("address")} />
        {showError("address") && <div style={fieldErrorStyle}>{errors.address}</div>}
      </Field>
      <div style={{ display: "grid", gridTemplateColumns: twoCol, gap: 12 }}>
        <Field label="City">
          <input value={form.city} onChange={(e) => set("city", e.target.value)} onBlur={() => markTouched("city")} style={errInputStyle("city")} />
          {showError("city") && <div style={fieldErrorStyle}>{errors.city}</div>}
        </Field>
        <Field label="State">
          <input value={form.state} onChange={(e) => set("state", e.target.value)} onBlur={() => markTouched("state")} style={errInputStyle("state")} />
          {showError("state") && <div style={fieldErrorStyle}>{errors.state}</div>}
        </Field>
      </div>
      <Field label="Pincode">
        <input
          value={form.pincode}
          onChange={(e) => set("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))}
          onBlur={() => markTouched("pincode")}
          inputMode="numeric"
          placeholder="6-digit pincode"
          style={errInputStyle("pincode")}
        />
        {showError("pincode") && <div style={fieldErrorStyle}>{errors.pincode}</div>}
      </Field>

      {/* Section C — Manager details */}
      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, margin: "16px 0 10px" }}>Manager details</div>
      <Field label="Manager name">
        <input value={form.manager} onChange={(e) => set("manager", e.target.value)} onBlur={() => markTouched("manager")} placeholder="Name of manager in charge" style={errInputStyle("manager")} />
        {showError("manager") && <div style={fieldErrorStyle}>{errors.manager}</div>}
      </Field>
      <div style={{ display: "grid", gridTemplateColumns: twoCol, gap: 12 }}>
        <Field label="Phone number">
          <input type="tel" value={form.managerPhone} onChange={(e) => set("managerPhone", e.target.value)} onBlur={() => markTouched("managerPhone")} placeholder="+91 98765 43210" style={errInputStyle("managerPhone")} />
          {showError("managerPhone") && <div style={fieldErrorStyle}>{errors.managerPhone}</div>}
        </Field>
        <Field label="Email address">
          <input type="email" value={form.managerEmail} onChange={(e) => set("managerEmail", e.target.value)} onBlur={() => markTouched("managerEmail")} placeholder="name@company.com" style={errInputStyle("managerEmail")} />
          {showError("managerEmail") && <div style={fieldErrorStyle}>{errors.managerEmail}</div>}
        </Field>
      </div>

      {/* Section D — Capacity and operations */}
      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, margin: "16px 0 10px" }}>Capacity and operations</div>
      <div style={{ display: "grid", gridTemplateColumns: twoCol, gap: 12 }}>
        <Field label="Total capacity (units)">
          <input type="number" min={0} value={form.totalCapacity} onChange={(e) => set("totalCapacity", e.target.value)} onBlur={() => markTouched("totalCapacity")} style={errInputStyle("totalCapacity")} />
          {showError("totalCapacity") && <div style={fieldErrorStyle}>{errors.totalCapacity}</div>}
        </Field>
        <Field label="Used capacity (units)">
          <input type="number" min={0} value={form.usedCapacity} onChange={(e) => set("usedCapacity", e.target.value)} onBlur={() => markTouched("usedCapacity")} style={errInputStyle("usedCapacity")} />
          {showError("usedCapacity") && <div style={fieldErrorStyle}>{errors.usedCapacity}</div>}
        </Field>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: twoCol, gap: 12 }}>
        <Field label="Headcount">
          <input type="number" min={0} value={form.headcount} onChange={(e) => set("headcount", e.target.value)} onBlur={() => markTouched("headcount")} style={errInputStyle("headcount")} />
          {showError("headcount") && <div style={fieldErrorStyle}>{errors.headcount}</div>}
        </Field>
        <Field label="Number of racks">
          <input type="number" min={0} value={form.rackCount} onChange={(e) => set("rackCount", e.target.value)} onBlur={() => markTouched("rackCount")} style={errInputStyle("rackCount")} />
          {showError("rackCount") && <div style={fieldErrorStyle}>{errors.rackCount}</div>}
        </Field>
      </div>

      {/* Section E — Additional information */}
      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, margin: "16px 0 10px" }}>Additional information</div>
      <Field label="Notes (optional)">
        <textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Access hours, special instructions, etc." rows={3} style={{ ...inputStyle, resize: "vertical", fontFamily: SANS }} />
      </Field>
    </>
  );

  if (embedded) return content;

  // Non-drawer fallback (kept for safety, not used by the current page)
  return (
    <Card>
      <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 16 }}>{editing ? "Edit Warehouse" : "Add Warehouse"}</div>
      {content}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <Button kind="primary" disabled={!isValid || submitting} onClick={handleSubmit}>
          {submitting ? (editing ? "Updating…" : "Saving…") : (editing ? "Update Warehouse" : "Add Warehouse")}
        </Button>
      </div>
    </Card>
  );
}

/* ============================================================
   WAREHOUSE EMPTY STATE — two variants: no warehouses at all,
   vs. filters/search returning nothing.
   ============================================================ */
function WarehouseEmptyState({ variant, onPrimary }) {
  const isNoResults = variant === "no-results";
  return (
    <div style={{ minHeight: 320, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "24px 20px" }}>
      <div style={{ width: 52, height: 52, borderRadius: 13, background: PAPER, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
        <Icon name="box" size={24} color={SLATE} />
      </div>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>
        {isNoResults ? "No matching warehouses" : "No warehouses registered"}
      </div>
      <div style={{ fontSize: 12.5, color: SLATE, maxWidth: 320, marginBottom: 16, lineHeight: 1.6 }}>
        {isNoResults
          ? "Try changing your search term or filters."
          : "Add your first warehouse to start tracking inventory, storage capacity, and stock movement by location."}
      </div>
      <Button kind="primary" onClick={onPrimary}>{isNoResults ? "Clear Filters" : "Add First Warehouse"}</Button>
    </div>
  );
}

/* ============================================================
   WAREHOUSE ACTIONS MENU — shared overflow "⋯" menu used by both
   the desktop table row and the tablet/mobile card, so click-away
   handling lives in exactly one place.
   ============================================================ */
function WarehouseActionsMenu({ w, onView, onEdit, onToggleStatus, onDelete }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [menuOpen]);

  return (
    <div ref={menuRef} style={{ position: "relative", flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
      <button
        onClick={() => setMenuOpen((v) => !v)}
        aria-label={`More actions for ${w.name}`}
        title="More actions"
        style={{ border: `1px solid ${LINE}`, background: "#fff", borderRadius: 6, width: 30, height: 30, cursor: "pointer", color: SLATE, fontSize: 16, lineHeight: 1 }}
      >
        ⋯
      </button>
      {menuOpen && (
        <div style={{ position: "absolute", top: "calc(100% + 4px)", right: 0, background: "#fff", border: `1px solid ${LINE}`, borderRadius: 8, boxShadow: "0 8px 24px rgba(14,27,46,0.15)", width: 170, overflow: "hidden", zIndex: 20 }}>
          {[
            { label: "View Details", action: onView },
            { label: "Edit", action: onEdit },
            { label: w.status === "ACTIVE" ? "Deactivate" : "Activate", action: onToggleStatus },
            { label: "Delete", action: onDelete, danger: true },
          ].map((item) => (
            <button
              key={item.label}
              onClick={() => { setMenuOpen(false); item.action(); }}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 12px", border: "none", background: "#fff", cursor: "pointer", fontSize: 12.5, fontFamily: SANS, color: item.danger ? RED : INK, borderBottom: `1px solid ${LINE}` }}
              onMouseEnter={(e) => (e.currentTarget.style.background = PAPER)}
              onMouseLeave={(e) => (e.currentTarget.style.background = "#fff")}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   WAREHOUSE CARD — tablet/mobile stacked view of one warehouse.
   ============================================================ */
function WarehouseCard({ w, cartonCount, onView, onEdit, onToggleStatus, onDelete }) {
  return (
    <div className="warehouse-card" style={{ border: `1px solid ${LINE}`, borderRadius: 8, padding: 16, marginBottom: 12, background: "#fff" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button onClick={onView} style={{ border: "none", background: "none", padding: 0, cursor: "pointer", fontSize: 14.5, fontWeight: 700, color: INK, textAlign: "left", fontFamily: SANS }}>
              {w.name}
            </button>
            <WarehouseStatusBadge status={w.status} />
          </div>
          <div style={{ fontSize: 11.5, color: SLATE, marginTop: 3, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontFamily: "monospace" }}>{w.warehouseCode || "—"}</span>
            <span>·</span>
            <span>{warehouseTypeLabel(w.warehouseType)}</span>
          </div>
        </div>
        <WarehouseActionsMenu w={w} onView={onView} onEdit={onEdit} onToggleStatus={onToggleStatus} onDelete={onDelete} />
      </div>

      <div style={{ fontSize: 12, color: SLATE, marginBottom: 10, lineHeight: 1.7 }}>
        {w.city || w.state ? <>{w.city}{w.city && w.state ? ", " : ""}{w.state}<br /></> : null}
        {w.manager && <>Managed by <b style={{ color: INK }}>{w.manager}</b><br /></>}
        <span style={{ display: "inline-flex", gap: 12, flexWrap: "wrap", marginTop: 2 }}>
          <span>Headcount: <b style={{ color: INK }}>{w.headcount || 0}</b></span>
          <span>Racks: <b style={{ color: INK }}>{w.rackCount || 0}</b></span>
          {cartonCount > 0 && <span>Cartons stored: <b style={{ color: INK }}>{cartonCount}</b></span>}
        </span>
      </div>

      <CapacityProgress used={w.usedCapacity || 0} total={w.totalCapacity || 0} />

      <div style={{ fontSize: 10.5, color: SLATE, marginTop: 10 }}>
        Last updated {fmtDate(w.updatedAt || w.createdAt)}
      </div>
    </div>
  );
}

/* ============================================================
   WAREHOUSE TABLE ROW — desktop full-width table row: Warehouse /
   Type / Location / Manager / Capacity / Status / Updated / Actions.
   ============================================================ */
function WarehouseTableRow({ w, cartonCount, onView, onEdit, onToggleStatus, onDelete }) {
  const cellStyle = { padding: "12px 14px", borderBottom: `1px solid ${LINE}`, verticalAlign: "top", fontSize: 12.5 };
  return (
    <tr>
      <td style={cellStyle}>
        <button onClick={onView} style={{ border: "none", background: "none", padding: 0, cursor: "pointer", fontSize: 13, fontWeight: 700, color: INK, textAlign: "left", fontFamily: SANS, display: "block" }}>
          {w.name}
        </button>
        <div style={{ fontSize: 11, color: SLATE, fontFamily: "monospace", marginTop: 2 }}>{w.warehouseCode || "—"}</div>
      </td>
      <td style={cellStyle}>{warehouseTypeLabel(w.warehouseType)}</td>
      <td style={cellStyle}>{w.city || w.state ? <>{w.city}{w.city && w.state ? ", " : ""}{w.state}</> : "—"}</td>
      <td style={cellStyle}>
        {w.manager || "—"}
        {cartonCount > 0 && <div style={{ fontSize: 10.5, color: SLATE, marginTop: 2 }}>{cartonCount} carton{cartonCount === 1 ? "" : "s"} stored</div>}
      </td>
      <td style={{ ...cellStyle, minWidth: 150 }}>
        <CapacityProgress used={w.usedCapacity || 0} total={w.totalCapacity || 0} />
      </td>
      <td style={cellStyle}><WarehouseStatusBadge status={w.status} /></td>
      <td style={{ ...cellStyle, color: SLATE, whiteSpace: "nowrap" }}>{fmtDate(w.updatedAt || w.createdAt)}</td>
      <td style={{ ...cellStyle, textAlign: "right" }}>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <WarehouseActionsMenu w={w} onView={onView} onEdit={onEdit} onToggleStatus={onToggleStatus} onDelete={onDelete} />
        </div>
      </td>
    </tr>
  );
}

/* ============================================================
   WAREHOUSE TOOLBAR — search, filters, sort, result count.
   ============================================================ */
function WarehouseToolbar({ search, setSearch, statusFilter, setStatusFilter, typeFilter, setTypeFilter, sortBy, setSortBy, resultCount, onClear, hasActiveFilters, isMobile }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ position: "relative", flex: isMobile ? "1 1 100%" : "1 1 220px", minWidth: 180 }}>
          <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: SLATE, pointerEvents: "none" }}>
            <Icon name="search" size={14} />
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, code, city, or manager…"
            style={{ ...inputStyle, paddingLeft: 30 }}
            aria-label="Search warehouses"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...inputStyle, flex: isMobile ? "1 1 47%" : "0 0 150px" }} aria-label="Filter by status">
          <option value="">All statuses</option>
          {WAREHOUSE_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ ...inputStyle, flex: isMobile ? "1 1 47%" : "0 0 170px" }} aria-label="Filter by warehouse type">
          <option value="">All types</option>
          {WAREHOUSE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{ ...inputStyle, flex: isMobile ? "1 1 100%" : "0 0 180px" }} aria-label="Sort warehouses">
          <option value="recent">Recently Updated</option>
          <option value="name">Name A–Z</option>
          <option value="capacity">Highest Capacity</option>
          <option value="utilHigh">Highest Utilisation</option>
          <option value="utilLow">Lowest Utilisation</option>
        </select>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div style={{ fontSize: 11.5, color: SLATE }}>Showing {resultCount} warehouse{resultCount === 1 ? "" : "s"}</div>
        {hasActiveFilters && (
          <button onClick={onClear} style={{ border: "none", background: "none", color: BLUE, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: SANS, padding: 0 }}>
            Clear Filters
          </button>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   WAREHOUSE STATUS DIALOG — confirms deactivate; reactivate is
   lightweight (no confirmation) per the spec.
   ============================================================ */
function WarehouseStatusDialog({ warehouse, onConfirm, onClose }) {
  return (
    <Modal title="Deactivate warehouse?" onClose={onClose} width={420}>
      <div style={{ fontSize: 13, color: SLATE, marginBottom: 20, lineHeight: 1.6 }}>
        This warehouse will remain in the system but will no longer be available for new inventory movements.
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button kind="ghost" onClick={onClose}>Cancel</Button>
        <Button kind="danger" onClick={() => { onConfirm(warehouse.id); onClose(); }}>Deactivate Warehouse</Button>
      </div>
    </Modal>
  );
}

/* ============================================================
   WAREHOUSE DELETE DIALOG — blocks deletion with a clear reason
   if the warehouse has linked cartons.
   ============================================================ */
function WarehouseDeleteDialog({ warehouse, isLinked, onConfirm, onClose }) {
  return (
    <Modal title="Delete warehouse?" onClose={onClose} width={420}>
      {isLinked ? (
        <>
          <div style={{ fontSize: 13, color: RED, marginBottom: 20, lineHeight: 1.6, background: "#FAE6E3", padding: "10px 12px", borderRadius: 6 }}>
            This warehouse cannot be deleted because it has linked records. Deactivate it instead.
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button kind="ghost" onClick={onClose}>Close</Button>
          </div>
        </>
      ) : (
        <>
          <div style={{ fontSize: 13, color: SLATE, marginBottom: 20, lineHeight: 1.6 }}>
            This action permanently removes the warehouse record. Warehouses linked to inventory or stock movements should not be deleted.
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button kind="ghost" onClick={onClose}>Cancel</Button>
            <Button kind="danger" onClick={() => { onConfirm(warehouse.id); onClose(); }}>Delete Warehouse</Button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ============================================================
   WAREHOUSE DETAILS — modal with overview, capacity, and
   placeholder inventory/activity sections. Inventory-per-warehouse
   isn't tracked elsewhere in this app yet beyond carton counts, so
   those sections show honest zero-states rather than invented
   numbers — see the spec note about not fabricating data.
   ============================================================ */
function WarehouseDetailsModal({ warehouse: w, cartons, activity, onClose, onEdit }) {
  const linkedCartons = cartons.filter((c) => c.warehouse_id === w.id);
  const relatedActivity = activity.filter((a) => a.detail.includes(w.name) || (w.warehouseCode && a.detail.includes(w.warehouseCode))).slice(0, 8);

  return (
    <Modal title={w.name} onClose={onClose} width={640}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 18, flexWrap: "wrap" }}>
        <WarehouseStatusBadge status={w.status} />
        <Pill text={warehouseTypeLabel(w.warehouseType)} tone="blue" />
        <span style={{ fontSize: 11.5, color: SLATE, fontFamily: "monospace" }}>{w.warehouseCode || "—"}</span>
      </div>

      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>Overview</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, fontSize: 12.5, marginBottom: 18 }}>
        <div><span style={{ color: SLATE }}>Address</span><br /><b>{w.address || "—"}</b></div>
        <div><span style={{ color: SLATE }}>City, State</span><br /><b>{w.city || "—"}{w.city && w.state ? ", " : ""}{w.state || ""}</b></div>
        <div><span style={{ color: SLATE }}>Pincode</span><br /><b>{w.pincode || "—"}</b></div>
        <div><span style={{ color: SLATE }}>Manager</span><br /><b>{w.manager || "—"}</b></div>
        <div><span style={{ color: SLATE }}>Phone</span><br /><b>{w.managerPhone || "—"}</b></div>
        <div><span style={{ color: SLATE }}>Email</span><br /><b>{w.managerEmail || "—"}</b></div>
        <div><span style={{ color: SLATE }}>Headcount</span><br /><b>{w.headcount || 0}</b></div>
        <div><span style={{ color: SLATE }}>Racks</span><br /><b>{w.rackCount || 0}</b></div>
      </div>
      {w.notes && (
        <div style={{ fontSize: 12.5, color: SLATE, fontStyle: "italic", marginBottom: 18, background: PAPER, padding: "8px 10px", borderRadius: 6 }}>
          {w.notes}
        </div>
      )}

      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>Capacity</div>
      <div style={{ marginBottom: 18 }}>
        <CapacityProgress used={w.usedCapacity || 0} total={w.totalCapacity || 0} />
        <div style={{ fontSize: 11.5, color: SLATE, marginTop: 6 }}>
          Available: <b style={{ color: INK }}>{Math.max(0, (w.totalCapacity || 0) - (w.usedCapacity || 0)).toLocaleString()} units</b>
        </div>
      </div>

      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>Inventory at this location</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 18 }}>
        <div style={{ border: `1px solid ${LINE}`, borderRadius: 6, padding: "10px 12px" }}>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{linkedCartons.length}</div>
          <div style={{ fontSize: 11, color: SLATE }}>Cartons currently stored</div>
        </div>
        <div style={{ border: `1px solid ${LINE}`, borderRadius: 6, padding: "10px 12px" }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: SLATE }}>—</div>
          <div style={{ fontSize: 11, color: SLATE }}>Low-stock / damaged tracking not set up yet</div>
        </div>
      </div>

      <div style={{ fontSize: 10.5, fontWeight: 700, color: SLATE, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>Recent activity</div>
      {relatedActivity.length === 0 ? (
        <div style={{ fontSize: 12, color: SLATE, marginBottom: 18 }}>No recorded activity mentions this warehouse yet.</div>
      ) : (
        <div style={{ marginBottom: 18 }}>
          {relatedActivity.map((a) => (
            <div key={a.id} style={{ fontSize: 12, padding: "7px 0", borderBottom: `1px solid ${LINE}` }}>
              <b>{a.action}</b> — <span style={{ color: SLATE }}>{a.detail}</span>
              <div style={{ fontSize: 10.5, color: SLATE, marginTop: 1 }}>{fmtTime(a.time)}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button kind="ghost" onClick={onClose}>Close</Button>
        <Button kind="primary" onClick={() => { onEdit(); onClose(); }}>Edit Warehouse</Button>
      </div>
    </Modal>
  );
}

/* ============================================================
   WAREHOUSES PAGE — header, summary cards, two-column layout
   (form + list) on desktop, stacked on mobile.
   ============================================================ */
function Warehouses({ store, onAddWarehouse, onUpdateWarehouse, onChangeWarehouseStatus, onDeleteWarehouse }) {
  const isMobile = useIsMobile();
  const tier = useViewportTier();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState(null); // null while drawer closed, or while adding
  const [viewingWarehouse, setViewingWarehouse] = useState(null);
  const [statusDialogFor, setStatusDialogFor] = useState(null);
  const [deleteDialogFor, setDeleteDialogFor] = useState(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [sortBy, setSortBy] = useState("recent");

  function openAddDrawer() {
    setEditingWarehouse(null);
    setDrawerOpen(true);
  }
  function openEditDrawer(w) {
    setEditingWarehouse(w);
    setDrawerOpen(true);
  }
  function closeDrawer() {
    setDrawerOpen(false);
    setEditingWarehouse(null);
  }

  function handleSubmit(fields) {
    if (editingWarehouse) {
      onUpdateWarehouse(editingWarehouse.id, fields);
    } else {
      onAddWarehouse(fields);
    }
    closeDrawer();
  }

  function handleDelete(id) {
    // If blocked, the dialog itself already shows the "linked records"
    // message (isLinked is computed before opening it) — nothing further
    // to do here on success or failure.
    return onDeleteWarehouse(id);
  }

  const hasActiveFilters = !!(search || statusFilter || typeFilter);
  function clearFilters() {
    setSearch(""); setStatusFilter(""); setTypeFilter("");
  }

  const filtered = store.warehouses.filter((w) => {
    const q = search.trim().toLowerCase();
    const matchesSearch = !q ||
      w.name.toLowerCase().includes(q) ||
      (w.warehouseCode || "").toLowerCase().includes(q) ||
      (w.city || "").toLowerCase().includes(q) ||
      (w.manager || "").toLowerCase().includes(q);
    const matchesStatus = !statusFilter || w.status === statusFilter;
    const matchesType = !typeFilter || w.warehouseType === typeFilter;
    return matchesSearch && matchesStatus && matchesType;
  });

  const sorted = [...filtered].sort((a, b) => {
    const utilOf = (w) => (w.totalCapacity > 0 ? w.usedCapacity / w.totalCapacity : -1);
    switch (sortBy) {
      case "name": return a.name.localeCompare(b.name);
      case "capacity": return (b.totalCapacity || 0) - (a.totalCapacity || 0);
      case "utilHigh": return utilOf(b) - utilOf(a);
      case "utilLow": return utilOf(a) - utilOf(b);
      case "recent":
      default: return (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || "");
    }
  });

  const cartonCountFor = (warehouseId) => store.cartons.filter((c) => c.warehouse_id === warehouseId).length;
  const tableColumns = ["Warehouse", "Type", "Location", "Manager", "Capacity", "Status", "Updated", ""];

  return (
    <div className="warehouses-page module-page">
      <div className="module-page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <div>
          <div className="module-page-title" style={{ fontSize: 24, fontWeight: 800 }}>Warehouses</div>
          <div className="module-page-description" style={{ fontSize: 13, color: SLATE, marginTop: 3 }}>Manage warehouse locations, storage capacity, managers, and inventory distribution.</div>
        </div>
        <Button
          kind="primary"
          onClick={openAddDrawer}
          style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}
        >
          <Icon name="plus" size={14} color="#fff" /> Add Warehouse
        </Button>
      </div>

      <WarehouseSummaryCards warehouses={store.warehouses} isMobile={isMobile} />

      <Card className="warehouse-registry-card" style={{ padding: store.warehouses.length === 0 ? 0 : 18 }}>
        {store.warehouses.length === 0 ? (
          <WarehouseEmptyState variant="empty" onPrimary={openAddDrawer} />
        ) : (
          <>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>Registered warehouses</div>
            <WarehouseToolbar
              search={search} setSearch={setSearch}
              statusFilter={statusFilter} setStatusFilter={setStatusFilter}
              typeFilter={typeFilter} setTypeFilter={setTypeFilter}
              sortBy={sortBy} setSortBy={setSortBy}
              resultCount={sorted.length}
              onClear={clearFilters}
              hasActiveFilters={hasActiveFilters}
              isMobile={isMobile}
            />
            {sorted.length === 0 ? (
              <WarehouseEmptyState variant="no-results" onPrimary={clearFilters} />
            ) : tier === "desktop" ? (
              // Full-width table on desktop
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      {tableColumns.map((c) => (
                        <th key={c} style={{ textAlign: c === "" ? "right" : "left", padding: "8px 14px", color: SLATE, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, borderBottom: `1px solid ${LINE}`, background: "#FAFBFC" }}>
                          {c === "" ? "Actions" : c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((w) => (
                      <WarehouseTableRow
                        key={w.id}
                        w={w}
                        cartonCount={cartonCountFor(w.id)}
                        onView={() => setViewingWarehouse(w)}
                        onEdit={() => openEditDrawer(w)}
                        onToggleStatus={() => (w.status === "ACTIVE" ? setStatusDialogFor(w) : onChangeWarehouseStatus(w.id, "ACTIVE"))}
                        onDelete={() => setDeleteDialogFor(w)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              // Stacked cards on tablet and mobile — avoids an unusable
              // wide table squeezed into a narrow viewport.
              sorted.map((w) => (
                <WarehouseCard
                  key={w.id}
                  w={w}
                  cartonCount={cartonCountFor(w.id)}
                  onView={() => setViewingWarehouse(w)}
                  onEdit={() => openEditDrawer(w)}
                  onToggleStatus={() => (w.status === "ACTIVE" ? setStatusDialogFor(w) : onChangeWarehouseStatus(w.id, "ACTIVE"))}
                  onDelete={() => setDeleteDialogFor(w)}
                />
              ))
            )}
          </>
        )}
      </Card>

      {drawerOpen && (
        <WarehouseDrawer
          editing={editingWarehouse}
          warehouses={store.warehouses}
          tier={tier}
          onSubmit={handleSubmit}
          onClose={closeDrawer}
        />
      )}

      {viewingWarehouse && (
        <WarehouseDetailsModal
          warehouse={viewingWarehouse}
          cartons={store.cartons}
          activity={store.activity}
          onClose={() => setViewingWarehouse(null)}
          onEdit={() => openEditDrawer(viewingWarehouse)}
        />
      )}

      {statusDialogFor && (
        <WarehouseStatusDialog
          warehouse={statusDialogFor}
          onConfirm={(id) => onChangeWarehouseStatus(id, "INACTIVE")}
          onClose={() => setStatusDialogFor(null)}
        />
      )}

      {deleteDialogFor && (
        <WarehouseDeleteDialog
          warehouse={deleteDialogFor}
          isLinked={store.cartons.some((c) => c.warehouse_id === deleteDialogFor.id)}
          onConfirm={handleDelete}
          onClose={() => setDeleteDialogFor(null)}
        />
      )}
    </div>
  );
}

/* ============================================================
   ACCOUNTABILITY
   ============================================================ */
function Accountability({ store }) {
  const [filter, setFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const tags = ["all", "production", "packing", "dispatch", "inventory", "system"];
  const tagLabels = { all: "All", production: "Production", packing: "Packing", dispatch: "Dispatch", inventory: "Inventory", system: "System" };
  const actors = [...new Set(store.activity.map((a) => a.user).filter(Boolean))].sort();
  const actions = [...new Set(store.activity.map((a) => a.action).filter(Boolean))].sort();

  const filtered = store.activity.filter((a) => {
    const matchesText = a.action.toLowerCase().includes(filter.toLowerCase()) || a.detail.toLowerCase().includes(filter.toLowerCase()) || a.user.toLowerCase().includes(filter.toLowerCase());
    const matchesTag = tagFilter === "all" || a.tag === tagFilter;
    const matchesDate = !dateFilter || String(a.time || "").slice(0, 10) === dateFilter;
    const matchesActor = !actorFilter || a.user === actorFilter;
    const matchesAction = !actionFilter || a.action === actionFilter;
    const warehouse = store.warehouses.find((w) => w.id === warehouseFilter);
    const matchesWarehouse = !warehouseFilter || (warehouse && a.detail.toLowerCase().includes(warehouse.name.toLowerCase()));
    return matchesText && matchesTag && matchesDate && matchesActor && matchesAction && matchesWarehouse;
  });

  return (
    <div className="accountability-page module-page">
      <div className="module-page-title" style={{ fontSize: 24, fontWeight: 800, marginBottom: 3 }}>Accountability</div>
      <div style={{ fontSize: 13, color: SLATE, marginBottom: 18 }}>The permanent record — who, what, and when, for every single action.</div>

      <div className="accountability-module-tabs" style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {tags.map((t) => (
          <Button key={t} kind={tagFilter === t ? "primary" : "ghost"} onClick={() => setTagFilter(t)}>{tagLabels[t]}</Button>
        ))}
      </div>

      <Card className="accountability-card">
        <div className="accountability-filters">
          <input aria-label="Filter by date" type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} style={inputStyle} />
          <select aria-label="Filter by actor" value={actorFilter} onChange={(e) => setActorFilter(e.target.value)} style={inputStyle}><option value="">All actors</option>{actors.map((actor) => <option key={actor}>{actor}</option>)}</select>
          <select aria-label="Filter by action" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} style={inputStyle}><option value="">All actions</option>{actions.map((action) => <option key={action}>{action}</option>)}</select>
          <select aria-label="Filter by warehouse" value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)} style={inputStyle}><option value="">All warehouses</option>{store.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        </div>
        <input placeholder="Search by action, detail, or person…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ ...inputStyle, marginBottom: 16 }} />
        <Table
          cols={["When", "Action", "Details", "By"]}
          rows={filtered.map((a) => [
            <span key={a.id + "t"} style={{ color: SLATE }}>{fmtTime(a.time)}</span>,
            <b key={a.id + "b"}>{a.action}</b>,
            a.detail,
            <span key={a.id + "u"} style={{ fontWeight: 600 }}>{a.user}</span>,
          ])}
        />
        {filtered.length === 0 && (
          <div style={{ textAlign: "center", padding: "26px 0" }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: INK, marginBottom: 3 }}>No entries match</div>
            <div style={{ fontSize: 12, color: SLATE }}>Try clearing the search box or switching the filter back to "All".</div>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ============================================================
   SETTINGS
   ============================================================ */
function Settings({ store, onAddStaff }) {
  const isMobile = useIsMobile();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("Warehouse Staff");

  return (
    <div className="settings-page module-page">
      <div className="module-page-title" style={{ fontSize: 24, fontWeight: 800, marginBottom: 4 }}>Settings</div>
      <div className="module-page-description" style={{fontSize:13,color:SLATE,marginBottom:18}}>Configure the current TraceNut prototype experience and manage selectable staff identities.</div>
      <div className="settings-overview-grid">
        {[
          ["General", "TraceNut workspace", "Core workspace preferences use the current prototype defaults."],
          ["Appearance", "Premium light interface", "The Nutrithy pink and dark-neutral theme is active."],
          ["Notifications", "Prototype notices", "Operational alerts remain in-app; external delivery is not connected."],
          ["Barcode and Labels", "EAN-13 workflow", "Existing scan, retail barcode, and carton-label behavior is preserved."],
          ["Warehouse Preferences", `${store.warehouses.filter((w) => w.status === "ACTIVE").length} active warehouses`, "Warehouse selection remains workflow-specific."],
          ["Data and Security", "Browser-local prototype", "Data stays in this browser tab within the existing prototype limitation."],
        ].map(([title,value,helper]) => <Card className="settings-section-card" key={title}><div className="settings-section-kicker">{title}</div><b>{value}</b><p>{helper}</p></Card>)}
      </div>
      <div className="settings-users-heading"><div><span>Users and Roles</span><h2>Selectable staff identities</h2></div><p>Role administration remains a prototype placeholder; adding staff uses the existing local behavior.</p></div>
      <div className="settings-users-grid" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 340px", gap: 20 }}>
        <Card className="settings-staff-card">
          <div style={{ fontWeight: 700, marginBottom: 13, fontSize: 14 }}>Staff ({store.staff.length})</div>
          <Table cols={["Name", "Email", "Role"]} rows={store.staff.map((u) => [u.name, u.email, <Pill key={u.id} text={u.role} tone="blue" />])} />
          <div style={{ fontSize: 11, color: SLATE, marginTop: 12 }}>Anyone on this list can be selected as the active user from the "Who's working the ledger right now?" screen.</div>
        </Card>
        <Card className="settings-add-staff-card">
          <div style={{ fontWeight: 700, marginBottom: 13, fontSize: 14 }}>Add staff</div>
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} /></Field>
          <Field label="Email"><input value={email} onChange={(e) => setEmail(e.target.value)} style={inputStyle} /></Field>
          <Field label="Role">
            <select value={role} onChange={(e) => setRole(e.target.value)} style={inputStyle}>
              <option>Admin</option><option>Warehouse Staff</option><option>Dispatch</option><option>Finance</option>
            </select>
          </Field>
          <Button className="settings-submit" kind="primary" disabled={!name || !email} onClick={() => { onAddStaff(name, email, role); setName(""); setEmail(""); }}>Add staff</Button>
        </Card>
      </div>
    </div>
  );
}
