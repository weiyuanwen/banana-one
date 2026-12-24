# tamplebanana Design

## Intent

Build an independent Chrome extension that lets a user replace text on a webpage and keeps the replacement after reload.

## Goals

- Start and stop an Edit text mode from the extension popup.
- Highlight and pick a text-bearing page element.
- Edit its text in an input and apply the replacement immediately.
- Persist replacement rules locally, scoped to the page, and reapply them after reload or dynamic DOM updates.
- Let the user review and remove saved rules.

## Non-goals

- Reproduce all DOM Studio features.
- Edit page structure, styling, images, or form values.
- Synchronize rules across devices or export them in the first version.

## Constraints

- Independent Chrome Manifest V3 extension named `tamplebanana`.
- Use `chrome.storage.local` for rules.
- Do not require a remote backend or third-party runtime dependency.
- Treat exact page URL as the initial rule scope, excluding URL fragments.

## Approaches

1. Independent extension with focused content scripts, popup, and local storage. Chosen by the user for a clean, standalone project.
2. Extract functionality from the existing DOM Studio extension. Not chosen.

## Behavior

The user starts Edit text mode from the popup, selects a text-bearing element, edits its content in an input, and presses Apply. The extension changes the visible text and saves a rule. On later page loads it matches the target and applies the saved text. It observes DOM changes to reapply rules on dynamic pages. If matching is ambiguous or missing, it leaves the page untouched for that rule.

## Proposed element matching

Store a target descriptor scoped to origin and pathname, with query parameters included where relevant. Prefer a stable unique `id`, then stable `data-*` attributes, then a CSS path anchored by tag names and sibling positions. Revalidate uniqueness before applying a rule. Do not use the original text as the sole selector because page text can change.

## Project structure

- `manifest.json`: MV3 metadata, permissions, popup, service worker, content script registration.
- `background/service-worker.js`: extension lifecycle and popup-to-tab messaging.
- `content/content-script.js`: mode and message coordination.
- `content/element-picker.js`: hover highlight and target selection.
- `content/text-editor.js`: inline editor input, Apply, Cancel.
- `content/apply-saved-rules.js`: rule matching, initial application, mutation observation.
- `popup/popup.html`, `popup/popup.css`, `popup/popup.js`: enable editing and list/remove saved rules for the current page.
- `storage/rules.js`: storage schema and CRUD helpers.
- `README.md`: load-unpacked setup and usage.

## Builder decisions

Use vanilla JavaScript and Chrome APIs. Store one record per page-target pair. Keep the editor UI in a Shadow DOM overlay to avoid page CSS collisions. Applying rules changes text content for the selected element. Dynamic reapplication should be debounced and guarded against self-triggered observer loops.
