# Chrome Web Store submission

## Store listing

**Name** Banana One – Webpage Text Editor

Keep the name and description limited to features in the submitted build. Chrome Web Store requires a single purpose and rejects listings that describe missing features. Rename to "Banana One – All-in-One Browser Toolkit" only when the CRM and Connect modules ship in this extension and the single-purpose statement is updated.

**Summary** Edit text displayed on websites and restore your local changes after reload.

**Description**

Banana One lets you select text on a website you authorize, replace it, and restore the replacement when you reload the page. Manage or remove saved edits in the popup. Use the Basic tab for page text and the FB Ads tab to inspect and locally adjust the display of visible Meta Ads Manager campaign fields. Changes are visible in your browser only and do not modify Meta data, budgets or campaigns. Website access is requested individually and can be revoked in the popup.

## Privacy tab

- Single purpose: Edit and restore locally displayed webpage text, including the visible campaign fields in Meta Ads Manager.
- Explain `storage` as saving edits, authorized sites and temporary unlock state. Explain `scripting` as registering the editor on authorized sites. Explain `activeTab` as identifying the current tab after a user invokes the extension. Explain optional host access as per-site permission for selecting text and restoring edits after reload.
- Disclose handling of website content and browsing activity as described in `PRIVACY.md`. Review the dashboard's current data categories and select the ones matching actual behavior.
- Enter the published [Banana Privacy Policy](https://gist.github.com/weiyuanwen/feb18d68a5affc5397aa0278d831c6c3) in the Privacy Policy field. Add a support contact to the listing before publishing. The source is `PRIVACY.md`. Update the public gist whenever the policy changes.
- Declare no data sale, unrelated use or creditworthiness use only if the published build and any associated services match those statements.

## Review instructions

Provide the reviewer the popup unlock passcode through the dashboard's Test instructions field. Open a regular webpage, unlock the popup, grant access to that site, then select Edit page text and apply a replacement. Reload to see the saved text. FB Ads requires an accessible Meta Ads Manager account with a visible campaign table. Explain that all changes are local display overrides. Supply a usable test environment if the reviewer needs one.

## Distribution

Package the extension with `manifest.json` at the ZIP root. Exclude development documentation and any secrets. Choose the intended visibility and submit for review after supplying the public policy URL, support contact and store images.
