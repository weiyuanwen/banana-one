# Chrome Web Store submission

## Store listing

**Name** Banana One – Facebook & Zalo Business Toolkit

Keep the description limited to features in the submitted build. Chrome Web Store requires a single purpose and rejects listings that describe missing features.

**Summary** Sales and advertising tools for Facebook, Zalo and TikTok Ads: edit page text, adjust Ads Manager display, sync and message Messenger contacts, message past customers on Zalo.

**Description**

Banana One gives businesses that sell and advertise on Facebook, Zalo and TikTok five tools in one popup, in Vietnamese or English:

- Edit page text: select text on any website you authorize, replace it, and keep the replacement after reload.
- Facebook Ads: inspect and locally adjust the display of visible Meta Ads Manager campaign fields. Changes are visible in your browser only and do not modify Meta data, budgets or campaigns.
- TikTok Ads: the same for the table open in TikTok Ads Manager. TikTok data, budgets and campaigns are not modified.
- Messenger Sales: scan your Messenger conversation list and save each contact's name, conversation link and approximate last-message date to your own CRM backend. You can choose to have Messenger open and the newest contacts scanned when Chrome starts (off by default). Then write a message, with an optional image, and send it to the contacts you choose, one at a time with a pause between them. You confirm the recipients and the content before anything is sent, or save a daily schedule that sends between the times you set, and can stop at any time. Your existing conversations are never read.
- Zalo Sales: get the phone numbers of past customers from your own CRM backend, find each one on Zalo Web, save the Zalo name and avatar link, and send the message you composed, one at a time with a pause and a daily limit you set. You confirm the recipients and the content first, or save a daily schedule, and can stop at any time.

Website access is requested one website at a time, and can be revoked in Chrome's extension settings.

## Privacy tab

- Single purpose: Sales and advertising tools for businesses on Facebook, Zalo and TikTok Ads: editing displayed page text, adjusting the local display of Ads Manager campaign fields, and saving Messenger contacts to the business's own CRM, and messaging the business's customers on Messenger and Zalo.
- `storage`: saves edits, campaign overrides, authorized sites, language choice, and Messenger Sales and Zalo Sales settings.
- `scripting`: registers the extension's page scripts on the websites the user authorizes (only the text editing scripts outside Facebook, Zalo and TikTok Ads), and enters the message the user composed into the Messenger message box.
- `alarms`: starts the sending schedule the user saved in Messenger Sales or Zalo Sales at its start time.
- `activeTab`: identifies the current tab after the user opens the popup.
- Optional host access (`https://*/*`, `http://*/*`): requested for one website at a time when the user chooses "Allow this site", never for all. Broad because the user picks where to edit text. Used for text selection on any website and, on Facebook, Zalo and TikTok Ads only, for Ads Manager reading, Messenger scanning, finding customers on Zalo Web, and sending the messages the user confirms or schedules.
- Remote code: none. All code is in the package.
- Data usage: select **Personally identifiable information** (contact display names, Messenger IDs, customers' phone numbers, Zalo names and avatar links exchanged with the user's configured backend), **Personal communications** (the text of messages the user sends with bulk send, recorded on that backend) and **Website content** (page text and Ads Manager fields read locally). Leave every other category unchecked if the build still matches `PRIVACY.md`.
- Certify: data is not sold, is not used for purposes unrelated to the single purpose, and is not used for creditworthiness. All three hold for this build.
- Privacy Policy field: the published [Banana Privacy Policy](https://gist.github.com/weiyuanwen/feb18d68a5affc5397aa0278d831c6c3). **Update the gist with the current `PRIVACY.md` before submitting.** Add a support contact to the listing before publishing.

## Review instructions

1. Open a Facebook page, open the popup, choose a feature, and select "Allow this site".
2. Edit page text: choose Edit page text, select text and apply a replacement. Reload to see the saved text.
3. Facebook Ads: needs an accessible Meta Ads Manager account with a visible campaign table. All changes are local display overrides.
4. Messenger Sales: needs a backend that implements the documented sync API. Supply a test backend URL and token, or state that the feature requires the business's own CRM. Existing conversations are never read.
5. Bulk send (tab **Gửi tin nhắn** / **Send message**): choose contacts, write a message, choose **Send**, then confirm the recipients and content in the dialog. **Test on a single link** sends to one conversation without a contact list.

## Distribution

Run `node scripts/package-store.mjs` to build `dist/banana-one-<version>.zip` with `manifest.json` at the ZIP root (no docs or secrets). Upload it as a new version of the existing item; the version must be higher than the published one.
