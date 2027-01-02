# Banana One Privacy Policy

Effective December 29, 2026

Banana One is a set of sales and advertising tools for businesses on Facebook, Zalo and TikTok Ads. It lets you replace text displayed on websites you allow in your own browser, adjust the local display of visible campaign fields in Meta Ads Manager and TikTok Ads Manager, save the list of people who messaged your Facebook Page or profile to a CRM backend that you configure, and send a message you write to contacts you choose from that list.

## Data handled

The extension only runs on websites you authorize, one by one. Text editing works on any website; every other feature only runs on Facebook, Zalo and TikTok Ads (ads.tiktok.com). On those pages it can read the page content needed for each feature:

- **Text editing:** the text you select and the information needed to find it again.
- **Facebook Ads:** the visible campaign name, results, cost per result, budget, amount spent, impressions and reach, plus campaign and ad account identifiers when available.
- **TikTok Ads:** the rows and columns shown in the TikTok Ads Manager table you have open, plus the row and advertiser account identifiers.
- **Messenger Sales:** from the Messenger conversation list, each contact's display name, Messenger conversation ID, conversation link, and the relative time label of the last message (for example "5 weeks ago"), which is converted into an approximate date. It also reads the name of the Facebook profile you are using, to confirm it matches the profile you entered. It does not read the content of your conversations. When you use bulk send, the extension opens each chosen conversation in your browser and sends the text and image you composed through Messenger, after you confirm the recipients and the content, or at the times you set if you save a schedule. Your backend then receives the message text, whether it had an image, and a fingerprint (hash) of the message used to avoid sending the same message twice, together with the contact's sent status. If a contact cannot be messaged, your backend instead receives a blocked mark with the reason. The image itself is not sent to your backend.
- **Zalo Sales:** when you start a run, the extension gets the names and phone numbers of your past customers from your backend, enters each phone number in the search box of Zalo Web, and reads the Zalo name and avatar link shown for it. It sends the text and image you composed through Zalo, after you confirm the recipients and the content, or at the times you set if you save a schedule. Your backend then receives the Zalo name, the avatar link, the name of the sending Zalo account, the message text, whether it had an image, a fingerprint (hash) of the message, and either the sent status or the reason the customer could not be messaged. It does not save the content of your Zalo conversations.

The extension stores authorized website origins, page URLs (including query strings), selected original and replacement text, element selectors, edit counts, saved campaign overrides, your language choice, the Messenger Sales settings (backend address, access token and profile name), and, if you save a schedule, its times, message text, image and chosen contacts' identifiers in Chrome's local extension storage. These values may include sensitive information from the pages you choose.

## Use and sharing

Text edits, campaign overrides and settings stay in your browser. Messenger Sales and Zalo Sales send the data listed above, together with the access token and profile name, only to the backend address you enter in its settings, which is normally your own business's CRM, and only when you run a scan or a bulk send, during the hours of a schedule you saved and have not turned off, or after your first scan when Messenger opens. If you turn on the option to open Messenger when Chrome starts (off by default), the extension opens Messenger by itself at that moment and sends the same contact data for the newest 250 conversations. Banana One's developer does not receive this data. The extension does not use analytics, does not sell user data, and does not use browsing data for advertising. Its use of data is limited to the features described above.

Before and after each message it sends, and when saving or loading stops during a scan, the extension checks the internet connection with an empty request to your backend address and to the site in use (Facebook or Zalo). That request carries no contact data, cookies or token.

## Control and deletion

You can remove saved text edits in the popup, reset a campaign in Facebook Ads or TikTok Ads, and revoke a website's access in Chrome's extension settings (Details → Site access). Revoking access to facebook.com also stops Messenger scanning. Clearing the Messenger Sales settings stops data from being sent. Contacts already sent to your backend are kept under that backend's own policies. To delete all locally stored extension data, remove the extension in Chrome.

## Contact

For privacy questions, use the support contact provided on the extension's Chrome Web Store listing.
