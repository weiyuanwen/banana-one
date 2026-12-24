# tamplebanana Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an independent Chrome MV3 extension that lets a user pick text, replace it, and retain the replacement after reload.

**Architecture:** A popup starts picker mode through a service worker. Content scripts select a page element, edit its text in a Shadow DOM panel, save a stable target descriptor to local extension storage, and reapply saved rules on page load and relevant DOM changes.

**Tech Stack:** Chrome Manifest V3, vanilla JavaScript, HTML, CSS, `chrome.storage.local`.

**Spec:** `docs/superpowers/specs/2026-12-13-tamplebanana-design.md`

## Global Constraints

- Extension name is `tamplebanana`.
- Scope saved rules to origin and pathname with query parameters where relevant, excluding fragments.
- Persist rules using `chrome.storage.local`.
- No remote backend or third-party runtime dependency.
- Do not mutate a target when its descriptor matches zero or multiple elements.

## Review Focus

- A selector that becomes ambiguous after reload must not change an arbitrary element. Verify zero/multiple matches are skipped.
- A page that replaces its DOM dynamically must eventually receive the saved text without observer loops. Verify applying a rule does not continually retrigger itself.
- Text containing markup characters must remain text. Verify the editor applies through `textContent`.
- Pages without a usable stable descriptor must fail safely and explain that the target could not be saved.
- Stopping picker mode or cancelling editing must remove highlights and temporary UI without saving.

---

### Task 1: Extension shell and rule storage

**Files:**
- Create: `manifest.json`
- Create: `background/service-worker.js`
- Create: `storage/rules.js`
- Create: `popup/popup.html`
- Create: `popup/popup.css`
- Create: `popup/popup.js`
- Create: `README.md`

**Interfaces:**
- `saveRule(rule)` stores or replaces a rule keyed by page and target identity.
- `getRulesForPage(pageKey)` returns rules for one page.
- `removeRule(ruleId)` deletes one rule.
- `pageKeyFromUrl(url)` returns origin plus pathname and query, without fragment.

**Steps:**
- [x] Define the MV3 manifest with active-tab, scripting, and storage permissions, popup and service-worker entry points, and registered content script modules.
- [x] Implement storage CRUD and page-key generation with namespaced storage key `tamplebanana.rules.v1`.
- [x] Build popup controls for starting edit mode and listing/removing saved page rules.
- [x] Document loading the unpacked extension and its basic use.

**Verification:** Load unpacked through Chrome Extensions and confirm popup opens without manifest or console errors.

### Task 2: Pick and edit page text

**Files:**
- Create: `content/content-script.js`
- Create: `content/element-picker.js`
- Create: `content/text-editor.js`
- Modify: `background/service-worker.js`

**Interfaces:**
- `startPicker()` enables hover highlighting and selection.
- `stopPicker()` removes picker listeners and highlight state.
- `openTextEditor(element)` opens an isolated editor initialized with the element's current text.
- `describeTarget(element)` returns a target descriptor only when it uniquely identifies the element in the current document.

**Steps:**
- [x] Route the popup edit command to the active tab's content script.
- [x] Implement hover highlighting, click selection, Escape cancellation, and listener cleanup.
- [x] Implement a Shadow DOM editor with current text, Apply, and Cancel controls.
- [x] On Apply, set `textContent`, derive a unique target descriptor, and send a save request. Reject targets without a unique descriptor.

**Verification:** On a local test page, select one heading, replace it with text containing `<` and `&`, and confirm it renders literally. Cancel must leave the text and saved rules unchanged.

### Task 3: Reapply saved text across page loads

**Files:**
- Create: `content/apply-saved-rules.js`
- Modify: `content/content-script.js`
- Modify: `storage/rules.js`

**Interfaces:**
- `applyRulesForCurrentPage()` loads page rules and applies only uniquely matched targets.
- `resolveTarget(descriptor)` returns an element only when exactly one element matches.
- `observeForSavedTargets()` debounces retries after page DOM changes and ignores extension-owned editor nodes.

**Steps:**
- [x] Implement descriptor resolution in priority order using unique `id`, stable `data-*` attribute, then CSS path with sibling positions.
- [x] Apply matching saved text after document startup, skipping missing and ambiguous targets.
- [x] Observe page mutations with debounce and loop protection so dynamically inserted target elements receive saved text.
- [x] Ensure editor overlays are excluded from matching and observation work.

**Verification:** On a local test page, apply a replacement, reload, and confirm the replacement returns. Replace the target node dynamically and confirm the saved text is reapplied once without a repeated mutation loop.

### Task 4: End-to-end review and documentation

**Files:**
- Modify: `README.md`
- Review all project files.

**Steps:**
- [ ] Load the extension unpacked and exercise start, select, edit, apply, reload, cancel, and rule removal.
- [ ] Confirm another page with a different pathname does not inherit the rule.
- [ ] Confirm ambiguous and missing target descriptors are skipped safely.
- [ ] Document supported page scope and the recovery action when a page changes its target structure.
