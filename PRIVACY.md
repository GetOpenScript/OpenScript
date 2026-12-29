# Privacy Policy for OpenScript

**Last updated:** December 29, 2026

OpenScript is an open-source browser extension designed with a strict privacy-first architecture.

### 1. Data Collection
OpenScript **does not collect, store, transmit, or sell** any personal information, browsing history, analytics, or user telemetry.

### 2. Local & Synced Storage
* **User Scripts:** Script names, code, and configurations are stored solely on your device using the browser's `storage.local` API.
* **Script State & Libraries:** Per-script values and downloaded `@require` library source are stored locally with the script that owns them.
* **Environment Secrets:** Variables and API tokens you add are stored via `chrome.storage.sync` and are only synchronized across your own browser sessions using your own Google account (Chrome) or Mozilla account (Firefox). Firefox for Android keeps them on the device. OpenScript has no access to external servers or databases.

OpenScript makes no analytics or telemetry requests. When you save a script containing `@require`, it requests each URL you declared to cache that library. Those hosts receive the ordinary network information associated with a download, such as your IP address.

The script store is a public GitHub repository. OpenScript downloads from `raw.githubusercontent.com` when you open **Browse**, view or install a store script, and every 6 hours to check for updates while you have a store script installed. GitHub receives the same ordinary network information. If you never open Browse or install a store script, no request is made.

### 3. Permissions Justification
* **`userScripts`:** Used exclusively to register and execute user-defined scripts inside pages you visit matching your `@match` rules.
* **`storage` & `unlimitedStorage`:** Used to save scripts, per-script state, cached libraries, and synced secrets.
* **`alarms`:** Used to check installed store scripts for updates.
* **Host Permissions (`*://*/*`):** Used to run scripts on configured `@match` URLs, download libraries from user-configured `@require` URLs, and load the script store.

### 4. Third-Party Sharing
OpenScript does not share, transfer, or sell user data to any third party under any circumstances.

### 5. Open Source & Contact
OpenScript is 100% open source. You can inspect the source code or contact the maintainers at:
https://github.com/GetOpenScript/OpenScript
