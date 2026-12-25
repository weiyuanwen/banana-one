# Messenger CRM: bulk send

## Intent

The operator already scans their Messenger inbox into the CRM backend (`modules/messenger-crm`).
Today they can only message one saved contact at a time, pasting text into the existing
conversation tab by hand. They want to compose one message (text + an optional shared image)
once, pick how many of their not-yet-contacted CRM leads to reach, and have the extension work
through that list on its own: one Messenger tab at a time, paced with a delay between sends,
marking each contact "sent" on the backend as it goes so a later run never messages the same
person twice.

The recipients are exclusively people who have themselves messaged the operator's Facebook page
before (rows the scanner already saved) — not cold outreach to strangers. The operator was told
that driving this from browser automation instead of Meta's official Send API risks their account
being rate-limited or restricted, and chose to keep the automation approach anyway.

## Goals

- Compose text + optional image once; reuse it for every recipient in the run.
- Pick how many leads to message out of the backend's not-yet-sent pool (e.g. 50 of 100).
- Work the list first-in-first-out, one open tab at a time: open the conversation, send the
  message (repeated `messagesPerContact`, default 1, times), mark it sent on the backend, close
  the tab, wait a delay, move to the next.
- Mark-sent is durable: a contact already sent never comes back in a later fetch of the same pool.
- The left-hand list is live: a contact disappears the moment it's marked sent, and the count of
  remaining/sent-so-far is visible while the run is in progress.
- Closing the dashboard tab (or pressing Dừng) stops the run after the in-flight contact finishes;
  nothing is left half-sent or double-counted.

## Non-goals

- No parallel sends — one tab, one conversation, at a time.
- No scheduling; the run starts only when the operator clicks Gửi.
- No Zalo support in this pass (Facebook Messenger only, same as the existing scanner).
- No change to the existing single-row manual send box on the "Danh sách Messenger" tab.
- No move to Meta's official Send API — out of scope for this change; the operator was offered it
  and chose the automation approach.

## Anti-goals

- A contact getting messaged twice in one run, or `sent_count` incremented more than once for one
  actual send, because of a retry or a tab that was slow to close.
- A run that silently skips a contact (image failed to attach, composer not found) without
  surfacing that failure to the operator — it must show as a visible per-contact error, not a
  quiet gap in the count.
- Losing track of progress if the dashboard tab closes mid-run: whatever was marked sent before
  the close stays marked sent; nothing resends on the next run.
- The message actually going out in Messenger but the mark-sent call failing or timing out, which
  would otherwise leave that contact unmarked and get them messaged again on the very next run —
  see "mark-sent failure" below.

## Constraints

- Reuses the single shared bearer token already configured in Cài đặt kết nối (same
  `MESSENGER_SYNC_TOKEN` the backend's sync/list routes check) — no new auth plumbing on either
  side.
- Must not change the existing `/messenger/contacts` behaviour used by the "Danh sách Messenger"
  scan tab: new filters are additive and off by default.
- Delay floor is 10 s, operator-settable, default 10 s — the operator's own anti-rate-limit pacing,
  chosen with the ToS/ban risk already accepted.
- One Messenger tab open at a time — `scanner.js`'s composer/account lookups assume a single
  active conversation tab; running more than one concurrently isn't supported by the current
  content script and is out of scope here.

## Approaches considered

**Image attachment into Messenger's composer.** Two ways to script it, both discussed with the
operator:
- *(chosen)* Drive the hidden `<input type="file">` behind Messenger's photo-attach button:
  rebuild the image as a `File` from the base64 payload, assign it via `DataTransfer`, dispatch
  `change`. This is the standard way automation tools set a file input's value, and the handler
  only reads `input.files` on `change` — it doesn't gate on the event being browser-trusted.
- *(fallback only)* Simulate a paste: a synthetic `ClipboardEvent("paste")` carrying the image in a
  `DataTransfer`. This is what the operator vaguely recalls trying before with inconsistent
  results — likely because synthetic paste events are untrusted (`isTrusted: false`) and some
  paste handlers check that. Kept as a fallback in `sendMessage` only if the file input can't be
  found, not as the primary path.

**Where the send loop runs.** Discussed and decided: in the dashboard page (same pattern as the
existing scan/Stop), not a background-service-worker queue. Simpler, and the operator confirmed
they're fine with the run stopping if they close the dashboard tab.

**Backend location.** The CRM backend is `~/Documents/GitHub/chanhdayngocthuytien/backend`
(Laravel + Filament), not this repo — confirmed with the operator. `MessengerContact`,
`MessengerContactController` and the Filament resource already exist there from the scanner work;
this change extends them rather than standing up something new.

## What's left to the builder

### Extension (`banana-one`)

- New file `modules/messenger-crm/dashboard/bulk-send.js`, loaded by `dashboard.html` alongside
  `dashboard.js`, kept separate so the send loop is its own unit rather than mixed into the scan
  code.
- Third tab "Gửi tin nhắn" on the dashboard, two columns with a live preview between them:
  - Left: the not-yet-sent contacts, paginated, same table look as the scan tab's list.
  - Middle: a preview of the message as it will be sent — the typed text and the chosen image
    (if any) — updating live as the operator edits either field, so they see exactly what every
    recipient gets before pressing Gửi.
  - Right: text area, file input (image, optional), number of recipients to send to, "số tin nhắn
    / người" (default 1), delay in seconds (min 10, default 10), Gửi/Dừng buttons, and a running
    status line (sent so far / remaining / last error if any).
- `crm-api.js` gains:
  - `listUnsent(settings, { page, perPage, since, until })` → `GET /messenger/contacts` with
    `unsent_only=1` and optional `last_message_from`/`last_message_to`.
  - `markSent(settings, conversationId, attemptId)` → `POST /messenger/contacts/{conversation_id}/mark-sent`
    with body `{ facebook_account_name, attempt_id }`.
- `scanner.js`'s `sendMessage` gains an optional image argument: locate the hidden file input,
  attach via `DataTransfer` + `change` (falling back to the paste simulation above only if no file
  input is found), wait for the attachment preview to render before clicking Gửi so the click
  doesn't fire before the upload finishes. New error codes alongside the existing ones:
  `attach-input-not-found`, `attachment-preview-timeout`.
- `bulk-send.js` loop: read the chosen image once into memory for the whole run (`FileReader`,
  never re-read per recipient); for each of the first N contacts, open a tab at `conversation_url`,
  wait for load, inject the scanner content script if missing (the existing `ensureScanner` helper
  in `dashboard.js`, shared rather than duplicated), send the message `messagesPerContact` times,
  call `markSent` on success, remove the row from the left list, close the tab; if more remain and
  the operator hasn't pressed Dừng, wait a randomised delay before the next contact — **my call**:
  a random value between the configured seconds and twice that, so a fixed number alone doesn't
  produce a perfectly even cadence. Say in review if you'd rather it send exactly the configured
  delay every time.
- A contact whose send fails (any error code above) is reported in the status line and skipped —
  not marked sent, not retried automatically within the same run.
- **Mark-sent failure after a successful send** — **my call**: a retry can't just repeat the same
  call, because the first attempt may have actually landed and only its response was lost — a
  blind retry would then double-increment `sent_count`, which is the exact thing the anti-goal
  forbids. So `markSent` is made idempotent: the extension generates one `attempt_id` (a random
  UUID) per contact before its first try and reuses it for every retry of that same contact;
  the backend stores the last applied `attempt_id` per contact and, when a request's `attempt_id`
  matches it, answers success without incrementing again. With that in place: retry the call up to
  3 times with a short backoff; if it still fails after 3 tries, the whole run halts (not just that
  one contact), the status line says to check the backend before starting another run, and that
  contact's tab is closed without being counted either way. Continuing the run and treating it as
  a per-contact skip would guarantee a duplicate send on the next run, which is exactly what the
  anti-goals rule out.
- **FIFO order** — **my call**: `listUnsent` orders by `first_seen_at` ascending (the lead the
  scanner saw first is messaged first), not `index`'s current `last_seen_at desc`. That's a new
  sort used only when `unsent_only` is passed, so the scan tab's existing order is untouched.
- **Image across the dashboard → content-script boundary** — **my call**: `bulk-send.js` reads the
  file once with `FileReader.readAsDataURL`, and sends `{ imageBase64, imageMime }` as plain
  fields in the same JSON `chrome.tabs.sendMessage` payload as the text (no separate channel).
  `scanner.js` decodes the base64 back into a `Blob`/`File` before building the `DataTransfer`.
- **More recipients than one page (`per_page` caps at 100)** — **my call**: `bulk-send.js` fetches
  additional pages from `listUnsent` as needed until it has assembled N contacts or the pool is
  exhausted, rather than capping a run at 100.
- **Image + `messagesPerContact` > 1** — **my call**: the image (when given) is re-attached before
  every one of the `messagesPerContact` sends for that contact, not just the first — Messenger's
  composer drops the attachment once a message is sent, so a repeat without re-attaching would
  silently become text-only.

### Backend (`chanhdayngocthuytien/backend`)

- Migration adding `sent_count` (unsigned int, default 0), `last_sent_at` (nullable timestamp,
  indexed) and `last_sent_attempt_id` (nullable string, for the idempotency check below) to
  `messenger_contacts`.
- `MessengerContactController::index` gains optional validated params: `unsent_only` (bool),
  `last_message_from`, `last_message_to` (dates, filtering on `last_message_at`). Omitted, the
  response is unchanged from today — the scan tab's list is unaffected.
- `MessengerContactController::markSent(Request, string $conversationId)`: same
  `authorizeExtension()` check, validates `facebook_account_name` and `attempt_id` (required
  string), 404s if no row matches that account + conversation id. If the row's
  `last_sent_attempt_id` already equals the request's `attempt_id`, responds with the current
  `sent_count`/`last_sent_at` unchanged (the retry already landed). Otherwise increments
  `sent_count`, sets `last_sent_at = now()` and `last_sent_attempt_id = attempt_id`.
- Route: `POST messenger/contacts/{conversation}/mark-sent`, in the same throttled
  `messenger/contacts` group as the existing routes.
- `MessengerContactResource`'s table gains `sent_count` and `last_sent_at` as toggleable columns,
  so the admin can see send history/stats without a separate page.

## Verification

- Extend `scripts/verify-chrome.mjs`'s Messenger fixture: a composer that accepts the file-input
  attach (assert a preview element appears after the simulated `change`), and a fake
  `POST /api/messenger/contacts/:id/mark-sent` on the fixture server; assert it's called once per
  sent contact with the right bearer token and body, and that the left-hand list shrinks by one
  each time.
- Backend: Laravel feature tests next to the existing sync/index ones — `markSent` (auth required,
  increments count, sets timestamp, 404 for a mismatched account), and `index`'s new filters
  (`unsent_only` excludes already-marked rows; the date filters scope on `last_message_at`).
