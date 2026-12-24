# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Assumption from the brief: advertising agency staff and business operators who work in Meta Ads Manager and want to tailor interface text to their workflows. The product may be presented commercially, but the sales model and customer roles are not confirmed.

## Product Purpose

Banana One is a Chrome extension for selecting webpage text, replacing it, and restoring the replacement after reload. Its slogan is “One extension. Endless possibilities.”. Success means users can tailor recurring interface text quickly and manage saved replacements for the page they are working on.

## Positioning

The product applies locally saved text replacements to live webpages through a point-and-select workflow.

## Operating Context

Users open the extension while working in a webpage, select an element, edit its text, and apply the change. Saved replacements can be reviewed or edited from the popup.

## Capabilities and Constraints

- Chrome Manifest V3 extension written in vanilla JavaScript, HTML, and CSS.
- Stores page-scoped replacement rules in chrome.storage.local.
- Reapplies rules after reload and dynamic DOM changes.
- Does not change the source website or submit changes to its server.
- Supports HTTP and HTTPS pages.
- User accounts, billing, team sharing, and per-customer white-label configuration are undecided.

## Brand Commitments

- Product name: Banana One.
- Slogan: “One extension. Endless possibilities.”.
- Visual direction: square-corner shadcn-inspired buttons with soft banana yellow and dark ink, maintaining WCAG AA text contrast.
- The user asked for a professional, personalized interface suitable for commercial use.
- The popup personalizes to the current site and its saved-rule count. A banana-bunch logo is supplied and used in the extension icon and popup.

## Evidence on Hand

The extension source and current product workflows are present in this project. No testimonials, customer logos, commercial claims, or usage metrics were supplied.

## Product Principles

- Keep the edit action immediate and easy to find.
- Make saved changes understandable in the context of the current site.
- Preserve user control over each replacement.
- Do not imply that a local visual edit changes the website's server data.
