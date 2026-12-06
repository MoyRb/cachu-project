# PWA Icon Identity Update — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the broken `/icon.svg` PWA icon references with the new PNG icon set across all 4 app manifests, the root layout, and the service worker.

**Architecture:** Three file edits + two file deletions. No new abstractions needed. All new icons are already present in `public/icons/`.

**Tech Stack:** Next.js 16 (manifest.ts, layout.tsx metadata API), Vanilla JS service worker (sw.js).

**Spec:** Approved in conversation — 2026-12-05.

## Global Constraints

- Preserve all app names, start_url, display, theme_color, background_color, permissions, and operating modes for all 4 apps.
- Do not modify Supabase, any API routes, or authentication logic.
- No git amend, no force-push.
- No new files except the plan doc itself.

## Review Focus

- Next.js may auto-generate icon metadata from `src/app/icon.svg` / `src/app/favicon.ico` and conflict with the explicit `metadata.icons` block — covered by Task 1 (deletion) and confirmed by build output.
- The maskable icon must carry `purpose: "maskable"` exactly (not `"any maskable"`); verified by Task 2 assertions.
- SW cache busting: old `cachu-static-v1` entries must be purged on activate; covered inherently by the version bump in Task 3 and the existing activate handler.
- `metadata.icons` in layout.tsx is shared across all 4 deploy targets — confirm it only references paths that exist in `public/icons/`; covered by Task 4 path check.

---

### Task 1: Remove conflicting Next.js auto-icon files

**Files:**
- Delete: `src/app/icon.svg`
- Delete: `src/app/favicon.ico`

- [ ] **Step 1: Delete both files**

```bash
rm src/app/icon.svg src/app/favicon.ico
```

- [ ] **Step 2: Verify they are gone**

Run: `ls src/app/icon* src/app/favicon* 2>&1`
Expected: "No such file or directory" for both.

---

### Task 2: Update manifest.ts — replace SVG icon with PNG icon set

**Files:**
- Modify: `src/app/manifest.ts`

**Change:** Replace every `icons` array (identical across all 4 entries) from:
```ts
icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }]
```
to:
```ts
icons: [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
]
```

Apply to: `customer` (line 15), `kiosk` (line 25), `staff` (line 35), `driver` (line 45).

- [ ] **Step 1: Edit manifest.ts** — replace all 4 `icons` arrays as above.

- [ ] **Step 2: Verify no `/icon.svg` reference remains**

Run: `grep -n "icon.svg" src/app/manifest.ts`
Expected: no output.

- [ ] **Step 3: Verify maskable entry is present**

Run: `grep -n "maskable" src/app/manifest.ts`
Expected: 4 lines (one per app entry).

---

### Task 3: Update sw.js — bump cache version and fix icon paths

**Files:**
- Modify: `public/sw.js`

**Changes:**
- Line 1: `"cachu-static-v1"` → `"cachu-static-v2"`
- Line 2: `STATIC_PATHS` — replace `"/icon.svg"` with `"/icons/icon-192.png"` and add `"/icons/icon-512.png"`

Result for line 2:
```js
const STATIC_PATHS = ["/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];
```

- [ ] **Step 1: Edit sw.js** — apply both changes.

- [ ] **Step 2: Verify no old references remain**

Run: `grep -n "icon.svg\|v1" public/sw.js`
Expected: no output.

---

### Task 4: Update layout.tsx — add favicon and apple-touch-icon metadata

**Files:**
- Modify: `src/app/layout.tsx`

**Change:** Add an `icons` field to the existing `metadata` export:
```ts
export const metadata: Metadata = {
  title: "CACHUBURGER",
  description: "CACHUBURGER — pedidos en línea",
  applicationName: "CACHUBURGER",
  icons: {
    icon: "/icons/icon-192.png",
    shortcut: "/icons/favicon.ico",
    apple: "/icons/apple-touch-icon.png",
  },
};
```

- [ ] **Step 1: Edit layout.tsx** — add `icons` block to metadata.

- [ ] **Step 2: Verify icon paths exist**

Run: `ls public/icons/icon-192.png public/icons/favicon.ico public/icons/apple-touch-icon.png`
Expected: all 3 files listed without error.

---

### Task 5: Verify, commit, and push

- [ ] **Step 1: Run lint**

Run: `npm run lint`
Expected: same result as before (1 pre-existing warning/error in useKitchenRole.ts, nothing new).

- [ ] **Step 2: Run build**

Run: `npm run build`
Expected: build completes successfully with no new errors.

- [ ] **Step 3: Stage and commit**

```bash
git add src/app/manifest.ts src/app/layout.tsx public/sw.js
git add -u src/app/icon.svg src/app/favicon.ico
git commit -m "feat(pwa): replace icon.svg with PNG icon set across all 4 app manifests

- manifest.ts: 192px, 512px, and maskable-512px PNGs for customer/kiosk/staff/driver
- layout.tsx: explicit favicon, shortcut, and apple-touch-icon metadata
- sw.js: bump cache to v2, pre-cache new icon paths
- remove src/app/icon.svg and src/app/favicon.ico (auto-icon conflicts)

Co-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>"
```

- [ ] **Step 4: Push to main**

Run: `git push origin main`
Expected: push accepted (no force, no amend).
