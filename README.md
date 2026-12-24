# Banana One

**One extension. Endless possibilities..** A lightweight Chrome Manifest V3 extension for replacing text on a webpage and restoring it after reload.

The popup shows the active site and the number of saved edits for that page. Use Ctrl+Shift+E (Control+Shift+E on Mac) to start selecting text, or launch the picker from the popup.

## Install

1. Open chrome://extensions in Chrome.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this project folder.
4. Open or reload an HTTP or HTTPS page.

## Use

1. Press **Ctrl+Shift+E** (Control+Shift+E on Mac), or open the Banana One popup and choose **Edit text on this page**.
2. Click the text element to edit.
3. Replace the text and choose **Apply**.
4. Reload the page to confirm the saved replacement is restored.
5. Reopen the popup to edit a saved replacement and choose **Apply**, or remove it.

Applying an edited saved replacement updates the current page immediately when the target still matches uniquely. The updated value is stored for the next reload as well.

The popup unlock lasts 30 minutes from successful password entry. Closing and reopening the popup does not restart that timer; after it expires, the two popup tabs require the password again. Restarting Chrome or reloading the extension also clears the temporary unlock session.

After unlocking, choose **Cho phép website** to grant access to the current website. Banana registers its scripts only for sites you authorize. Use **Thu hồi quyền website** to revoke access. Existing saved edits remain in local storage until removed.

The FB Ads tab changes only local browser display. It does not update Meta campaigns, budgets or account data.

Basic and FB Ads share a limit of 30 successful Apply actions. The count starts with the first save in this version and is stored locally in Chrome. Removing an edit or resetting a campaign does not reset the count. After the limit is reached, new edits are blocked and the extension displays an error. Existing saved edits can still be removed.

## Chrome Web Store

The [submission guide](docs/STORE-SUBMISSION.md) includes listing and privacy declarations. The [privacy policy](docs/PRIVACY.md) is also [published online](https://gist.github.com/weiyuanwen/feb18d68a5affc5397aa0278d831c6c3). Run `node scripts/package-store.mjs` to produce a ZIP with the manifest at its root.

For an isolated Chrome check, run `node scripts/verify-chrome.mjs`. Set `CHROME_BIN` to override the Chrome executable path. This check uses a fixture origin pregranted in a temporary build because headless Chrome cannot accept the native permission prompt.

Rules are stored in chrome.storage.local and scoped to the current URL, including its query parameters (parameter order is normalized) and excluding its fragment. If a page changes its structure and a saved target no longer identifies exactly one element, the extension skips that rule. Remove the stale rule and select the updated element again.

The extension supports regular HTTP and HTTPS pages. Browser internal pages and Chrome Web Store pages do not allow content scripts.
