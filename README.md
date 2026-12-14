![Dynamic Debugger](docs/banner.jpg)

# Dynamic Debugger

A Chrome and Microsoft Edge extension for Dynamics 365. Open the side panel to **Detect** a Journeys form or **Fill** a lookup with a list of names.

## Install

[Chrome Web Store](https://chromewebstore.google.com/detail/dynamics-365-form-debugge/kdhnliicfgopcijgepghgohnhafphohf) · [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/dynamics-365-form-debugge/ceoaoafhphcpdokfdfkiilmndbepbbec)

To try **v2.0.16** from this repository, open `chrome://extensions` or `edge://extensions`, enable **Developer mode**, select **Load unpacked** and choose [Chrome-Edge](Chrome-Edge/). No build step is required.

Click the extension icon to open the side panel. Save any work before changing **Settings → Extension features**, as the toggle reloads the active page.

## Detect

Open a Customer Insights – Journeys form and select **Detect**. Click the **Form ID** to copy it. If the form loaded after you opened the panel, select **Refresh** to scan again without reloading the page.

- Hidden fields appear with a green outline. Editing a field updates the value the website submits.
- On HTTPS pages at `mkt.dynamics.com` and its subdomains, the extension adds `#d365mkt-nocache` to request an uncached form.
- Detect checks the first form in the main page. For a form inside an iframe, open its standalone URL.

## Fill

1. Open an editable Dynamics lookup. For example, open a Journeys form with a Currency field or a CRM segment with a multi-value condition.
2. Open **Fill** and select the lookup row. Use **Refresh** if you change conditions.
3. For a single lookup, enter one display name such as `British Pound`. Clear an existing selection on the form first. For multi-value pickers, paste one name per line or a spreadsheet column. Select **Populate**.
4. Review the results below the version number and check the selected records before saving.

Fill ignores case and repeated spaces, skips duplicates and keeps existing selections. If records share a name, it selects the **first available exact match** in Dynamics display order. A trailing record type such as `(Lead)` can be ignored when matching.

**Stop** keeps completed selections. Dynamic Debugger never submits the form, saves the record or activates the segment.

## Privacy and access

Dynamic Debugger stores only your enabled preference locally and collects no telemetry. Fill keeps names in memory. Dynamics may send lookup searches to its servers before you save.

The extension requests access to all sites because third-party websites can embed Journeys forms. Fill supports Dynamics CRM pickers and Journeys lookup fields on HTTPS pages, including script-embedded forms. Open iframe forms at their standalone URL. See [privacy and permissions](docs/PRIVACY_POLICY.md).

[Support](https://mylokaye.me) · [Changelog](CHANGELOG.md) · [Apache 2.0 licence](LICENSE)

An independent extension by Mylo Kaye, unaffiliated with Microsoft or Google.
