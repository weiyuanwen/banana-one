# Zalo CRM: message past customers by phone number

Status: approved by the user on 2026-12-28, with two additions: every number is set by hand in Settings, and the avatar link is
saved with the Zalo name. Items marked **(proposal)** were the builder's calls and are part of what was approved.

## Intent

Send advertising to past customers on Zalo the way the Messenger "Gửi tin nhắn" tab does. The list is phone numbers from the
CRM; the extension finds each number on Zalo Web, saves the customer's Zalo name, sends the message and records the result.

**Non-goals:** Zalo OA/ZNS, reading conversations, scanning the Zalo contact list, sending friend requests, changing the
Messenger module.

**Failures even if it "works":** the same person gets the same message twice; a customer is marked blocked because Zalo limited
the sender; the customer's CRM name is overwritten; a message goes to a different person than the one searched for.

## Approaches

- **A. Separate module, chosen by the user.** Messenger keeps working untouched; some dashboard code is similar in two places.
- B. One send page with a channel switch. Less repetition, but rewrites the working Messenger page.
- C. Zalo OA/ZNS. No browser automation, but needs a verified OA, approved templates and fees, and is not what was asked.

## Who gets messages

Customers in `chanhdayngocthuytien` with at least one order in status `completed` ("Đã giao"), a valid Vietnamese mobile number,
not deleted and not blocked for Zalo. The user asked for customers who have bought; reading that as "delivered" is a
**(proposal)**. Same repeat rule as Messenger: never the same message twice in a row; with nothing composed, the list shows only
customers never messaged.

## Backend (`chanhdayngocthuytien`)

Table `zalo_contacts`, one row per customer **(proposal: not per sending account, so two accounts never message the same person
twice)**: `customer_id` unique, `zalo_name`, `zalo_account_name` (last sender), `sent_count`, `last_sent_at`,
`last_sent_message`, `last_sent_message_key`, `last_sent_attempt_id`, `blocked_at`, `blocked_reason`. The phone stays on the
customer. A row is created on the first result.

Endpoints use the same bearer token as Messenger:

- `GET /api/zalo/contacts`: `page`, `per_page`, `message_key`, `last_order_weeks`. Returns customer id, CRM name, phone, Zalo
  name, last delivery date and last message key.
- `POST /api/zalo/contacts/{customer}/mark-sent`: `attempt_id`, `message`, `message_key`, `zalo_name`, `account_name`. Idempotent
  by `attempt_id`.
- `POST /api/zalo/contacts/{customer}/mark-blocked`: `reason`, and `zalo_name` when it was found.

`customers.name` is never changed. The admin gets "Khách Zalo": name, phone, Zalo name, last message, blocked reason, filters,
"Bỏ chặn", and "Ngừng gửi" for customers who ask not to be messaged **(proposal)**.

## Extension (`modules/zalo-crm/`)

A fourth popup menu item, "Zalo CRM", opens its own page:

```
Zalo CRM                         Tài khoản gửi: Ngọc Thủy Tiên  [Cài đặt]
1 Chọn khách            2 Soạn tin             3 Gửi
[Mua lần cuối v]        [ nội dung ... ]       Gửi cho  [ 20 ] khách
[ ] Tên     Số ĐT       [Chọn ảnh]             Nghỉ     [ 30 ] giây
[ ] Tên     Số ĐT       Xem trước              Hôm nay đã gửi 12/30
                                               [ Gửi 18 khách ]
```

- The API address and token are the ones already saved for Messenger CRM.
- Confirmation dialog, progress, countdown, Stop and the final report work as in Messenger.
- One Zalo tab is opened per run and reused for every number, then closed **(proposal: the user described a new tab; Zalo Web is
  believed to allow only one active tab. To be checked live.)**
- Pause between customers: 30 s minimum, random up to double. Daily limit: 30 customers by default, editable **(proposal)**.

For each customer: search the number, open the result, check that it is the result for this number, read the Zalo name, enter
the text and image, send, save.

| What happens | Result |
|---|---|
| Sent, or possibly sent | marked sent, with the Zalo name; a warning if unconfirmed |
| Number not on Zalo | blocked: "Không tìm thấy số này trên Zalo" |
| Does not accept messages, or no message box | blocked with that reason; the Zalo name is still saved |
| Signed out, wrong account, Zalo limits searching or sending | the run stops; nobody is marked blocked |
| Five customers in a row blocked | the run stops with a warning, since the cause is probably the sender **(proposal)** |
| Other error | skipped, tried again next time |

## Seen on live Zalo Web, 2026-12-28

- Search `#contact-search-input` answers a script-made `input` event in about 0.5 s. The result is `#friend-item-<uid>` with the
  number in `.txt-highlight`; "not found" is `[data-translate-inner="STR_UNVALID_SEARCH_NUM_PHONE"]`.
- After "not found" the previous conversation stays open, so the header avatar's `data-ava-uid` is compared with the result
  before typing and again before Send.
- `#richInput` takes a synthetic text `paste` once the caret is inside its line element; Zalo then replaces the element.
- The signed-in name is in the tab title, "Zalo - <name>".
- An open Zalo tab is reused instead of opening a second one.
- One real message (text and image) was sent with `content/sender.js`, with the user's approval: it arrived as a single message.
- Only one tab per account is active: another one shows a "Kích hoạt" dialog and no search box, reported as `zalo-not-ready`.
- Not confirmed: the refusal and limit notices.

## Was to be confirmed on live Zalo Web

Search box, result for a phone number, Zalo name, message box and its editor, image paste, Send, sent confirmation, the text of
the "not found", "does not accept messages" and "limited" notices, how to read the signed-in account's name, and behaviour with
two tabs. Nothing is sent during this check. Sending is tested first to a number the user names.

## Checks

Backend feature tests for eligibility, the repeat rule, blocking and idempotency. A Zalo fixture page in `verify-chrome.mjs` for
each row of the table above. Fixtures do not prove live behaviour, so the first live send is watched by the user.
`docs/PRIVACY.md` and `docs/STORE-SUBMISSION.md` are updated: phone numbers and Zalo names are new data.
