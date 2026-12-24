# Chrome Web Store submission

## Store listing

**Name** Banana One – Facebook & Zalo Business Toolkit

Keep the description limited to features in the submitted build. Chrome Web Store requires a single purpose and rejects listings that describe missing features. There is no Zalo feature yet beyond text editing on Zalo pages, so do not advertise one.

**Summary** Sales and advertising tools for Facebook and Zalo: edit page text, adjust Ads Manager display, sync Messenger contacts to your CRM.

**Description**

Banana One gives businesses that sell and advertise on Facebook and Zalo three tools in one popup, in Vietnamese or English:

- Edit page text: select text on a Facebook or Zalo page you authorize, replace it, and keep the replacement after reload.
- FB Ads: inspect and locally adjust the display of visible Meta Ads Manager campaign fields. Changes are visible in your browser only and do not modify Meta data, budgets or campaigns.
- Messenger CRM: scan your Messenger conversation list and save each contact's name, conversation link and approximate last-message date to your own CRM backend. Message content is never read.

Website access is requested individually for Facebook and Zalo, and can be revoked in Chrome's extension settings.

## Privacy tab

- Single purpose: Sales and advertising tools for businesses on Facebook and Zalo: editing displayed page text, adjusting the local display of Ads Manager campaign fields, and saving Messenger contacts to the business's own CRM.
- `storage`: saves edits, campaign overrides, authorized sites, language choice and Messenger CRM settings.
- `scripting`: registers the extension's page scripts on the Facebook/Zalo sites the user authorizes.
- `activeTab`: identifies the current tab after the user opens the popup.
- Optional host access (`https://*.facebook.com/*`, `https://*.zalo.me/*`): requested per site when the user chooses "Allow this site", and used for text selection, Ads Manager reading, and Messenger scanning.
- Remote code: none. All code is in the package.
- Data usage: select **Personally identifiable information** (contact display names and Messenger IDs sent to the user's configured backend) and **Website content** (page text and Ads Manager fields read locally). Leave every other category unchecked if the build still matches `PRIVACY.md`.
- Certify: data is not sold, is not used for purposes unrelated to the single purpose, and is not used for creditworthiness. All three hold for this build.
- Privacy Policy field: the published [Banana Privacy Policy](https://gist.github.com/weiyuanwen/feb18d68a5affc5397aa0278d831c6c3). **Update the gist with the current `PRIVACY.md` before submitting.** Add a support contact to the listing before publishing.

## Review instructions

1. Open a Facebook page, open the popup, choose a feature, and select "Allow this site".
2. Edit page text: choose Edit page text, select text and apply a replacement. Reload to see the saved text.
3. FB Ads: needs an accessible Meta Ads Manager account with a visible campaign table. All changes are local display overrides.
4. Messenger CRM: needs a backend that implements the documented sync API. Supply a test backend URL and token, or state that the feature requires the business's own CRM. Message content is never collected.

## Distribution

Run `node scripts/package-store.mjs` to build `dist/banana-one-<version>.zip` with `manifest.json` at the ZIP root (no docs or secrets). Upload it as a new version of the existing item; the version must be higher than the published one.
