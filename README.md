# OpenScript

A lightweight, modern script manager built on Manifest V3 and the native `userScripts` API, for Chrome and Firefox (desktop and Android).

**[Install from Chrome Web Store](https://chromewebstore.google.com/detail/openscript/dkelmgdchndagjemmodhkphdikhpnfol)** · **[Install from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/openscript/)**

| Browse | Script page | Scripts | Secrets |
| :---: | :---: | :---: | :---: |
| ![Browse tab](public/browse.png) | ![A script's page in the store](public/script-page.png) | ![Installed scripts](public/scripts.png) | ![Secrets](public/secrets.png) |

## Prerequisites

OpenScript requires Chrome 138 or newer. To run scripts:

1. Install OpenScript from the [Chrome Web Store](https://chromewebstore.google.com/detail/openscript/dkelmgdchndagjemmodhkphdikhpnfol).
2. Open `chrome://extensions`.
3. Select **Details** on the OpenScript extension card.
4. Enable **Allow User Scripts**.

On Firefox 153 or newer (desktop or Android), install it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/openscript/), then open OpenScript and press **Allow**.

## Browse the store

The **Browse** tab lists scripts from [GetOpenScript/Store](https://github.com/GetOpenScript/Store). Open one to see its README, the sites it runs on and the secrets it reads, then press **Install**.

- **Auto-update** is on for each script you install, with a switch to turn it off. OpenScript checks every 6 hours while the browser is open.
- An update that adds a site, library or secret waits for you to accept it.
- Editing a store script turns its auto-update off, so your changes aren't replaced. You can turn it on again, and the next update then replaces them, or restore the store version from its page.
- In **Scripts**, store scripts have a small tag that shows whether they update by themselves. Press the tag or the name to open the script's store page.
- If you already pasted the same script yourself, installing replaces its code and keeps its saved data.

## Writing scripts

Scripts use a small metadata block followed by ordinary JavaScript. OpenScript supplies the async wrapper, so top-level `await`, `return`, and isolated declarations work without boilerplate.

```javascript
// ==UserScript==
// @name         GitHub Repo Stats
// @version      1.0.0
// @description  Logs repository metadata
// @match        https://github.com/*
// @run-at       document_idle
// ==/UserScript==

const [, owner, repo] = location.pathname.split('/');
if (!owner || !repo) return;

const response = await fetch(`https://api.github.com/repos/${owner}/${repo}`);
console.log(await response.json());
```

### Metadata

| Directive | Description | Required |
| :--- | :--- | :--- |
| `@name` | Name displayed in the popup | Yes |
| `@version` | Version displayed beside the script name | No |
| `@match` | Chrome match pattern; repeat for multiple patterns | Yes |
| `@description` | Short summary displayed in the popup | No |
| `@run-at` | `document_idle`, `document_start`, or `document_end` | No |
| `@require` | HTTP(S) library URL; repeat for multiple libraries | No |
| `@secret` | A secret the script reads: `NAME`, `[NAME]` or `[NAME=default]`, then ` - ` and what it is for; repeat for multiple secrets | To read secrets |

The editor’s run-at selector is authoritative when a script is saved. Bare match URLs are normalized: `github.com/*` becomes `*://github.com/*`, and `https://github.com` becomes `https://github.com/*`.

### Secrets and environment variables

Secrets saved in the popup are synchronized through `chrome.storage.sync` (Firefox for Android keeps them on the device) and passed to the scripts that declare them with `@secret`. A script can't read any other secret.

```javascript
// ==UserScript==
// @name         Private Repo Stats
// @match        https://github.com/*
// @secret       SERVER_URL       - Required
// @secret       [GH_PAT]         - Optional, undefined until you set it
// @secret       [THEME=dark]     - Optional, "dark" until you set it
// ==/UserScript==

const token = env.GH_PAT; // or OpenScript.env.GH_PAT
```

### Per-script storage

Every script gets isolated, persistent storage backed by `chrome.storage.local`:

```javascript
await OpenScript.storage.set('repo_cache', { size: 1024 });
const cached = await OpenScript.storage.get('repo_cache'); // undefined when absent
const keys = await OpenScript.storage.list();
await OpenScript.storage.delete('repo_cache');
```

Stored keys are scoped to the current script and survive reloads and browser restarts. Orphaned values are removed when the popup opens after their script has been deleted.

### Cross-origin network requests

Make cross-origin requests that bypass page CORS and CSP restrictions using the extension's privileged background worker:

```javascript
const response = await OpenScript.fetch('https://api.example.com/data', {
  headers: { Accept: 'application/json' },
  credentials: 'include', // includes browser cookies for the target domain
});
const data = await response.json();
```

`OpenScript.fetch(url, options)` returns a native `Response` instance supporting `.json()`, `.text()`, `.arrayBuffer()`, `.blob()`, `.status`, `.ok`, and `.headers`. See the [Cross-origin fetch guide](docs/fetch.md) for full options and examples.

### Popup buttons

Scripts can add buttons under their entry in the popup's Scripts tab, for example to open a settings panel or trigger an action on the current page:

```javascript
OpenScript.button('Settings', () => openSettingsPanel());

if (location.pathname.startsWith('/issues'))
  OpenScript.button('Export issues', exportIssues);

const remove = OpenScript.button('One-time action', doThing);
remove(); // takes the button away again
```

Buttons are registered at runtime, so they show only for scripts running on the active tab. A script that matches `*://*/*` therefore shows its buttons on any regular web page, but not on pages where Chrome blocks user scripts, such as `chrome://` pages and the Chrome Web Store. Clicking a button runs its handler inside the page in the script's world, then closes the popup.

### External libraries

Use `@require` to cache libraries when a script is saved:

```javascript
// ==UserScript==
// @name         Alerts
// @match        *://*/*
// @require      https://cdn.jsdelivr.net/npm/sweetalert2@11.26.26
// ==/UserScript==

await Swal.fire('OpenScript is ready');
```

Libraries are prepended in declaration order inside the isolated `USER_SCRIPT` world. The cached source avoids page CSP restrictions and remains available offline. If a refresh fails, OpenScript uses the last cached copy; a script with a dependency that has never been cached is not registered.

## Development

```bash
npm install
npm run dev
npm test
npm run build
npm run build:icons
npm run zip
npm run zip:firefox
```

Set `VITE_STORE_URL` when building to use another store, such as a local copy.

## Privacy

OpenScript does not track users or send analytics. Script code and per-script state stay in `chrome.storage.local`; secrets use `chrome.storage.sync`. URLs declared with `@require` are contacted only to download their requested libraries. The store is contacted when you open **Browse** and to check installed store scripts for updates. See the [Privacy Policy](PRIVACY.md).

## License

[WTFPL](LICENSE)
