// The script store: a GitHub repo with an index.json and one folder per script.

import { getScripts, updateScripts } from './storage.js';
import { parseMeta, normalizeMatch, getMetaRunAt } from './parser.js';

export const STORE_URL = import.meta.env?.VITE_STORE_URL || 'https://raw.githubusercontent.com/GetOpenScript/Store/main';
export const STORE_PAGE = 'https://github.com/GetOpenScript/Store/blob/main';

const get = async path => {
  const res = await fetch(`${STORE_URL}/${path}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`the store returned HTTP ${res.status}`);
  return res.text();
};

export const fetchReadme = id => get(`scripts/${id}/README.md`);

export const fetchIndex = async () => {
  const { schema, scripts } = JSON.parse(await get('index.json'));
  if (schema !== 1) throw new Error('this store needs a newer OpenScript');
  return scripts.filter(({ id }) => typeof id === 'string' && /^[\w-]+$/.test(id));
};

const access = ({ matches = [], requires = [], secrets = [] }) => ({
  matches: matches.map(normalizeMatch), requires, secrets: secrets.map(s => s.key),
});

// Sites, libraries and secrets that `to` asks for and `from` doesn't.
export const addedAccess = (from, to) => {
  const [a, b] = [access(from), access(to)];
  return Object.keys(b).flatMap(k => b[k].filter(v => !a[k].includes(v)));
};

export const isNewer = (a, b) => {
  const [x, y] = [a, b].map(v => String(v).split('.').map(n => parseInt(n) || 0));
  const i = [0, 1, 2, 3].find(i => (x[i] || 0) !== (y[i] || 0));
  return i !== undefined && (x[i] || 0) > (y[i] || 0);
};

const sha256 = async text => [...new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
)].map(b => b.toString(16).padStart(2, '0')).join('');

// The code must be exactly what the index describes, since the index is what the user was shown.
export const downloadScript = async entry => {
  const code = await get(`scripts/${entry.id}/script.os.js`);
  if (await sha256(code) !== entry.hash)
    throw new Error('the download does not match the store index, try again in a few minutes');
  const meta = parseMeta(code);
  if (meta.version !== entry.version || JSON.stringify(meta.secrets) !== JSON.stringify(entry.secrets)
      || addedAccess(entry, meta).length || addedAccess(meta, entry).length)
    throw new Error('the script does not match its store listing');
  return code;
};

const applyEntry = (old, { id, version, hash }, code, autoUpdate = true) => {
  const { name, description, matches, requires } = parseMeta(code);
  return {
    enabled: true, ...old, name, version, description, matches, requires, code,
    id: old?.id || `script_${Date.now()}`,
    runAt: getMetaRunAt(code) || 'document_idle',
    updatedAt: Date.now(),
    store: { id, version, hash, autoUpdate },
  };
};

// Installs, updates or restores a store script. `replaceId` turns a pasted copy into the store version.
export const installStoreScript = async (entry, { replaceId, autoUpdate } = {}) => {
  const code = await downloadScript(entry);
  return updateScripts(scripts => {
    const old = scripts.find(s => s.store?.id === entry.id) || scripts.find(s => s.id === replaceId);
    const next = applyEntry(old, entry, code, autoUpdate ?? (old?.store && !!(old.store.autoUpdate || old.store.resume)));
    return old ? scripts.map(s => s === old ? next : s) : [next, ...scripts];
  });
};

// Editing turns auto-update off. The user can turn it on again, and then the next update replaces the edits.
// `resume` remembers that it was on, for when the edits are replaced by hand.
export const markEdited = store => (
  { ...store, edited: true, autoUpdate: false, resume: store.autoUpdate || store.resume }
);

const canAutoUpdate = (script, entry) =>
  script.store.autoUpdate && !addedAccess(parseMeta(script.code), entry).length;

// Applies what may update by itself and marks the rest as available. Returns whether any code changed.
export const checkStoreUpdates = async () => {
  const installed = (await getScripts()).filter(s => s.store);
  if (!installed.length) return false;
  const index = await fetchIndex();
  const found = new Map(await Promise.all(installed.map(async script => {
    const entry = index.find(e => e.id === script.store.id && isNewer(e.version, script.store.version));
    const code = entry && canAutoUpdate(script, entry) && await downloadScript(entry).catch(error => {
      console.warn(`[OpenScript] ${script.name}: ${error.message}`);
    });
    return [script.id, { entry, code }];
  })));
  let changed = false;
  await updateScripts(scripts => scripts.map(script => {
    const { entry, code } = found.get(script.id) || {};
    if (!script.store || !found.has(script.id)) return script;
    // The user may have edited, removed or updated it during the download
    if (code && isNewer(entry.version, script.store.version) && canAutoUpdate(script, entry)) {
      changed = true;
      return applyEntry(script, entry, code, true);
    }
    const available = entry && isNewer(entry.version, script.store.version) ? entry.version : undefined;
    return { ...script, store: { ...script.store, available } };
  }));
  return changed;
};
