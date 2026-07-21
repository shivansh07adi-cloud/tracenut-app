# TraceNut

A raw-material-to-dispatch traceability and inventory prototype for Nutrithy's
makhana product line — batches, lot codes, warehouse registry, categorized
destinations, scan-to-pack, and a full accountability log.

This is a **front-end-only prototype**: all data lives in React state for the
current browser tab and resets on refresh. There is no backend/database.

## Requirements

- Node.js 18+ (Node 20 LTS recommended)
- npm 9+

## Local development

```bash
npm install
npm run dev
```

Opens at `http://localhost:5173` by default.

## Production build

```bash
npm run build
```

Outputs static files to `dist/`. Preview the production build locally with:

```bash
npm run preview
```

## Deploying

### Vercel
1. Push this folder to a GitHub repo.
2. Import the repo in Vercel.
3. Framework preset: **Vite**. Build command: `npm run build`. Output
   directory: `dist`. No environment variables are required.

### Netlify
- Build command: `npm run build`
- Publish directory: `dist`

### Any static host
Run `npm run build` and upload the contents of `dist/` — it's a fully
static single-page app with no server-side requirements.

## Project structure

```
.
├── index.html          Vite entry HTML
├── package.json
├── vite.config.js
└── src/
    ├── main.jsx         React root mount
    └── App.jsx          The entire application (all components)
```

`App.jsx` intentionally contains the whole app in one file to match how it
was built and iterated on — it's organized into clearly commented sections
(design tokens, seed data, atoms/UI primitives, then one component per tab:
Dashboard, Inventory, Production, Orders, Destinations, Warehouses,
Accountability, Settings).

## Notes for whoever picks this up next

- Every mutating action funnels through `patch()` in the root `TraceNutFinal`
  component, which also appends an entry to the in-memory Accountability log
  — if you add a new action, log it the same way for consistency.
- Recipes are keyed by `line_id + size + flavour` (not just line + size) —
  each flavour at a given pack size can have its own bill of materials.
- Destinations are grouped by a fixed `DESTINATION_CATEGORIES` list and each
  destination can hold multiple physical locations.
- Warehouses are a separate registry from Destinations — warehouses are
  where cartons are *stored*, destinations are where they're *shipped to*.
- **Warehouses page**: "+ Add Warehouse" (header) and "Add First Warehouse"
  (empty state) both open a right-side drawer (`WarehouseDrawer`) hosting
  the add/edit form — there's no permanent form taking up page space.
  Drawer width is 560px on desktop, 78vw on tablet, 100vw on mobile
  (`useViewportTier`), with a sticky header/footer and its own scroll.
  Closing the drawer (backdrop click, close icon, Cancel, or Escape) while
  the form has real changes shows a "Discard unsaved changes?" dialog
  (`DiscardChangesDialog`) — dirtiness is tracked by comparing the live
  form against the values it opened with, not just "has anything been
  typed." The registered-warehouse list is a full-width table on desktop
  (`WarehouseTableRow`) and stacked cards on tablet/mobile
  (`WarehouseCard`), sharing one overflow-menu component
  (`WarehouseActionsMenu`). Full CRUD with search/filter/sort, status
  (Active/Inactive/Under Maintenance), capacity tracking with a
  utilisation bar, auto-suggested warehouse codes, and a details modal.
  Deleting a warehouse is blocked if any carton still references it via
  `warehouse_id` (deactivate instead — see `deleteWarehouse`). Only
  `ACTIVE` warehouses appear in the Orders → Pack a carton picker. All
  original fields (`name`, `address`, `pincode`, `manager`, `headcount`,
  `notes`) were kept as-is (not renamed) since Orders reads them directly
  — new fields (`warehouseCode`, `warehouseType`, `status`, `city`,
  `state`, `managerPhone`, `managerEmail`, `totalCapacity`,
  `usedCapacity`, `rackCount`, `createdAt`, `updatedAt`) are additive.
  This app has no backend/database/router/TypeScript/test framework by
  design (single-file in-memory prototype, matching every other page) —
  the Warehouses redesign follows that same pattern rather than
  introducing persistence, routing, or tooling used nowhere else in the
  app. The shared `Button` component's disabled/enabled/hover/focus
  states were also reworked for clearer contrast (a disabled button now
  looks genuinely muted instead of just a faded version of enabled) — this
  benefits every button in the app. The `Modal` component closes on
  Escape and moves focus into the dialog on open, which benefits every
  modal in the app, not just warehouses.
- **Registering pre-existing stock** (Production → "Register existing
  stock" toggle) creates a batch flagged `backfilled: true`. It skips
  material deduction entirely and goes straight to `Sealed` + `inspected`,
  since it represents stock that already physically existed before it was
  entered — not something manufactured through this app. It still gets a
  real EAN-13 and a printable label like any other batch, and flows
  through the normal Pack a Carton step from there. Any UI that implies
  materials were consumed (the BOM checklist, the "materials consumed"
  summary) is deliberately suppressed for these batches, since nothing was
  actually deducted for them — see the `backfilled` checks in the
  `Production` component and `registerExistingStock` in the root
  component.
- Registering existing stock can also capture the barcode already printed
  on the physical box (scan it, or type it in) as `originalEan13` on the
  batch — kept *alongside* the new TraceNut-generated `ean13`, not
  replacing it. Scanning either code later (e.g. Orders → Pack a carton)
  resolves to the same batch, so old boxes stay scannable without needing
  to be relabeled first. This field is optional — leave it blank for stock
  that never had a barcode, and it'll just get a fresh TraceNut label.
- **Barcode scanning requires HTTPS.** `getUserMedia` (camera access) only
  works in a secure context — this works automatically on Vercel/Netlify,
  but camera scanning will silently fail to request permission on a plain
  `http://` deployment. Local `npm run dev` over `http://localhost` is
  exempt from this and works fine for testing.
- Barcodes are real **EAN-13** codes (13 numeric digits with a valid GS1
  check digit) — the same format already printed on physical boxes, so any
  standard barcode scanner (not just this app) can read them. Structure:
  `890` (fixed prefix) + product's 3-digit lot-code prefix + 5-digit serial
  + a type flag (`0` = batch, `1` = carton) + computed check digit. See
  `makeEan13` / `ean13CheckDigit` / `isValidEan13` near the top of
  `App.jsx`.
- Batch labels (Production, per batch → "🏷 view label") encode the
  batch's EAN-13 — scan these at Orders → Pack a carton. Carton labels
  (Orders, per carton → "🏷 view label") encode the carton's own separate
  EAN-13 — scan these via the "📷 Scan carton" button in Orders to
  reserve/dispatch/return. The two are not interchangeable — the type flag
  digit means a batch barcode will never accidentally match as a carton or
  vice versa. Manual entry also accepts the short internal lot/carton code
  (e.g. `130-003`) as a faster alternative to typing all 13 digits.
- Camera decoding is restricted to the EAN-13 format only (via ZXing's
  `DecodeHintType.POSSIBLE_FORMATS`) — this keeps the scanner fast and
  prevents it from misreading unrelated barcodes in frame as a match.
