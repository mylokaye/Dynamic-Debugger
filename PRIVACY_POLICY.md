# Dynamic Debugger privacy policy

Prepared for version 2.0.16 on 13 December 2026. This source is ready to publish at the extension's public privacy-policy URL; preparing it here does not change that website.

Dynamic Debugger is an independent Chrome and Microsoft Edge extension by Mylo Kaye for inspecting and testing Dynamics 365 Customer Insights - Journeys forms.

## Local form inspection

The extension reads the detected Dynamics Form ID and displays it in its side panel. It inspects controls within the first detected Dynamics form container and creates editable debug copies of hidden controls. These operations happen in the current page session. It does not collect or transmit form data to a developer-operated service, retain form IDs or values, or record browsing history, credentials, or telemetry.

Editing a debug copy updates the original form control. If you submit the website's form, that website may transmit the edited value through its normal submission process. The website controls that submission and applies its own privacy terms.

## Bulk lookup

Fill lists editable Dynamics CRM pickers and Journeys lookups on HTTPS pages, including forms embedded by third-party sites. The host page can read names entered into its lookup fields. Names pass from the side panel to the active tab’s extension script when you choose Populate. Populate compares existing selections and suggestions and enters pasted names into the selected picker. Dynamics can transmit searches under its own privacy terms before saving. The latest result for the tab remains in memory for the side panel until dismissed, replaced, disabled or the document is unloaded. The extension keeps the list in memory, never logs it and does not send it to another service.

## Cache bypass and page URLs

While enabled, the extension automatically adds the `#d365mkt-nocache` marker on HTTPS pages at `mkt.dynamics.com` and its subdomains. It reads the relevant tab URL to manage this marker and show its state in the side panel. URLs and browsing history are not retained or transmitted by the extension. The marker tells the Dynamics form loader to bypass its form cache; it does not disable all browser caching.

## Local storage

The extension stores one enabled/disabled preference through `chrome.storage.local`. The preference stays in the browser's local extension storage and is not sent to a server. Form values, page content, Form IDs, and submission data are not persisted. Uninstalling the extension removes its local extension storage.

## Permissions

- `scripting` lets Detect read the Form ID on Refresh if the content script is absent. It also lets Fill reconnect the packaged scripts when you select Refresh on an already-open HTTPS form tab. It uses existing site access and does not reload the page.
- `sidePanel` displays extension controls alongside the active tab without granting additional website access.
- `activeTab` lets the invoked side panel read the active tab URL and request the detected Form ID or open Bulk lookup.
- `storage` remembers whether extension features are enabled.
- `*://*.dynamics.com/*` host access lets the service worker read supported tab URLs and manage the cache-bypass marker. Automatic URL changes are limited to the HTTPS Marketing-domain family.
- `<all_urls>` content-script access supports Dynamics forms embedded by script on third-party websites. Journeys form inspection is limited to a detected Dynamics form container, rather than unrelated controls throughout a page. Cross-origin iframe forms are not inspected through their host page.

## External sites

The extension has no analytics, advertising, remote executable code, or developer-operated data-collection endpoint. Selecting Open support in Settings opens `https://mylokaye.me` in a browser tab. The website then receives an ordinary browser visit under its own privacy policy; the extension does not attach form values or Form IDs to that link.

## Contact and changes

For privacy questions, contact Mylo Kaye at `mylo@mylokaye.com` or through the public Form-Debugger-D365 GitHub repository. The public policy will be updated if the extension's data handling materially changes.

Dynamic Debugger is not affiliated with, endorsed by, or sponsored by Microsoft Corporation or Google.
