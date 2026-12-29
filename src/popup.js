import {
  getScripts, updateScripts, getSecrets, saveSecrets, garbageCollectScriptStorage,
} from './utils/storage.js';
import { parseMeta, getBoilerplate, getMetaRunAt } from './utils/parser.js';
import { isUserScriptsAvailable, getTabButtons, clickTabButton } from './utils/userScripts.js';
import { renderIcons, icon } from './utils/icons.js';
import { esc } from './utils/html.js';
import { fetchIndex, fetchReadme } from './utils/store.js';
import { renderReadme } from './utils/markdown.js';
import { renderStore, installedOf, pastedCopyOf } from './store-view.js';
import { VERSION } from './version.js';

// Application State
const state = {
  tab: 'list', // 'list' | 'editor' | 'secrets' | 'store'
  editingId: null,
  scripts: [],
  secrets: {},
  revealedSecrets: new Set(),
  userScriptsReady: true,
  search: '',
  tabId: null,
  buttons: {}, // scriptId -> OpenScript.button registrations in the active tab
  store: { index: null, error: '', search: '', id: null, readmes: {}, auto: {}, busy: null },
  newSecret: null, // secret to fill in for a store script, which the popup then returns to
};

const $ = sel => document.querySelector(sel);
const app = $('#app');
const isFirefox = !!chrome.runtime.getManifest().browser_specific_settings;
const isAndroid = /Android/.test(navigator.userAgent); // storage.sync stays on the device there
document.documentElement.classList.toggle('mobile', isAndroid);
const syncScripts = refreshRequires =>
  chrome.runtime.sendMessage({ type: 'SYNC_SCRIPTS', refreshRequires });

// Toast feedback helper
let toastTimeout;
const showToast = (msg, isErr = false) => {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `fixed bottom-8 left-1/2 -translate-x-1/2 text-xs px-3 py-1.5 rounded shadow-lg transition-all z-50 font-medium ${
    isErr ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
  }`;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.classList.add('hidden'), 2200);
};

const setScripts = scripts => state.scripts = scripts.map(s => ({
  ...s,
  version: parseMeta(s.code || '').version,
  runAt: getMetaRunAt(s.code || '') || s.runAt || 'document_idle',
}));
const changeScripts = async change => setScripts(await updateScripts(change));

// Initialize & Load
const init = async () => {
  state.userScriptsReady = await isUserScriptsAvailable();
  await syncScripts(false);
  const [scripts, secrets] = await Promise.all([getScripts(), getSecrets()]);
  await garbageCollectScriptStorage(scripts.map(s => s.id));
  setScripts(scripts);
  state.secrets = secrets;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tabId = tab?.id ?? null;
  if (state.tabId !== null) state.buttons = await getTabButtons(state.tabId, state.scripts);
  render();
};

// Actions
const setTab = (tab, editingId = null) => {
  state.tab = tab;
  state.editingId = editingId;
  if (tab !== 'secrets') state.newSecret = null;
  render();
};

const toggleScript = async id => {
  const s = state.scripts.find(x => x.id === id);
  if (!s) return;
  const enabled = !s.enabled;
  await changeScripts(scripts => scripts.map(x => x.id === id ? { ...x, enabled } : x));
  await syncScripts(false);
  render();
  showToast(`Script ${enabled ? 'enabled' : 'disabled'}`);
};

const runButton = async (scriptId, id) => {
  const button = state.buttons[scriptId]?.find(b => b.id === id);
  if (!button) return;
  try {
    if (await clickTabButton(state.tabId, scriptId, button)) return window.close();
  } catch {}
  showToast('Button is no longer available on this page', true);
};

const deleteScript = async id => {
  if (!confirm('Delete this user script?')) return;
  await changeScripts(scripts => scripts.filter(s => s.id !== id));
  await Promise.all([syncScripts(false), garbageCollectScriptStorage(state.scripts.map(s => s.id))]);
  render();
  showToast('Script deleted');
};

const saveCurrentScript = async () => {
  const textarea = $('#editor-code');
  if (!textarea) return;
  const code = textarea.value.trim();
  if (!code) return showToast('Script cannot be empty', true);

  const meta = parseMeta(code);
  const runAt = getMetaRunAt(code) || $('#run-at-select')?.value || 'document_idle';
  const build = existing => ({
    ...existing,
    id: state.editingId || `script_${Date.now()}`,
    name: meta.name,
    version: meta.version,
    description: meta.description,
    matches: meta.matches,
    requires: meta.requires,
    requireCache: existing?.requireCache || {},
    runAt,
    code,
    enabled: existing ? existing.enabled : true,
    updatedAt: Date.now(),
    ...(existing?.store && {
      store: { ...existing.store, edited: existing.store.edited || existing.code.trim() !== code },
    }),
  });

  await changeScripts(scripts => scripts.some(s => s.id === state.editingId)
    ? scripts.map(s => (s.id === state.editingId ? build(s) : s))
    : [build(), ...scripts]);
  const result = await syncScripts(true);
  setScripts(await getScripts());
  setTab('list');
  if (!result.success) showToast(`Saved, but not synced: ${result.errors[0]}`, true);
  else if (result.warnings.length) showToast('Saved using cached dependencies');
  else showToast('Script saved & synced!');
};

const addSecret = async (key, val) => {
  const k = key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const v = val.trim();
  if (!k) return showToast('Enter variable name', true);
  state.secrets[k] = v;
  await saveSecrets(state.secrets);
  await syncScripts(false);
  if (state.newSecret) setTab('store');
  else render();
  showToast(`Saved secret: ${k}`);
};

const removeSecret = async k => {
  delete state.secrets[k];
  state.revealedSecrets.delete(k);
  await saveSecrets(state.secrets);
  await syncScripts(false);
  render();
  showToast(`Removed secret: ${k}`);
};

// Store
const loadStore = async () => {
  Object.assign(state.store, { index: null, error: '' });
  render();
  try {
    state.store.index = await fetchIndex();
  } catch (error) {
    state.store.error = error.message;
  }
  if (state.tab === 'store') render();
};

const openStore = async (id = null) => {
  state.store.id = id;
  setTab('store');
  if (!state.store.index) await loadStore();
  if (!id || state.store.readmes[id]) return;
  try {
    state.store.readmes[id] = renderReadme(id, await fetchReadme(id));
  } catch {
    state.store.readmes[id] = '<p>The README could not be loaded.</p>';
  }
  if (state.tab === 'store' && state.store.id === id) render();
};

const installFromStore = async (id, question = '') => {
  const entry = state.store.index.find(s => s.id === id);
  const copy = pastedCopyOf(state, entry);
  const updating = !!installedOf(state, entry);
  if (copy) question = `Replace the code of your copy of "${entry.name}"?`;
  if (state.store.busy || (question && !confirm(question))) return;
  state.store.busy = id;
  render();
  const result = await chrome.runtime.sendMessage({
    type: 'STORE_INSTALL', entry, replaceId: copy?.id, autoUpdate: updating ? undefined : state.store.auto[id],
  });
  state.store.busy = null;
  setScripts(await getScripts());
  render();
  const missing = entry.secrets.filter(s => !s.optional && !state.secrets[s.key]).map(s => s.key);
  if (!result?.ok) showToast(`Not installed: ${result?.error}`, true);
  else if (!result.sync.success) showToast(`Installed, but not running: ${result.sync.errors[0]}`, true);
  else if (missing.length) showToast(`Installed. Add ${missing[0]} to use it`);
  else showToast(updating ? `Updated to v${entry.version}` : 'Installed! Reload the page to run it');
};

const toggleAutoUpdate = async id => {
  const script = state.scripts.find(s => s.store?.id === id);
  if (!script) {
    state.store.auto[id] = !(state.store.auto[id] ?? true);
    return render();
  }
  const autoUpdate = !script.store.autoUpdate;
  await changeScripts(scripts => scripts.map(s =>
    s.id === script.id ? { ...s, store: { ...s.store, autoUpdate } } : s));
  render();
  if (!autoUpdate) return;
  await chrome.runtime.sendMessage({ type: 'STORE_CHECK' });
  setScripts(await getScripts());
  render();
};

const storeActions = {
  open: openStore,
  back: () => openStore(),
  reload: loadStore,
  install: id => installFromStore(id),
  restore: id => installFromStore(id, 'Replace your edits with the store version?'),
  auto: toggleAutoUpdate,
  remove: id => deleteScript(state.scripts.find(s => s.store?.id === id).id),
  secret: key => {
    state.newSecret = key;
    setTab('secrets');
    $('#new-secret-val').focus();
  },
};

// UI Templates
const renderHeader = () => `
  <header class="bg-white border-b border-slate-200 px-3 py-2 flex fit items-center justify-between shrink-0 shadow-xs">
    <div class="flex items-center gap-2 cursor-pointer" id="nav-brand">
      <img src="/icons/icon-16.png" class="w-4 h-4 rounded-sm" />
      <span class="font-bold text-sm tracking-tight text-slate-900 flex items-center gap-1.5">
        OpenScript
        <span class="desktop-only text-[10px] font-mono px-1 py-0.2 rounded bg-slate-100 text-sky-700 border border-slate-200">${VERSION}</span>
      </span>
    </div>
    <nav class="flex items-center gap-1 text-xs font-medium whitespace-nowrap">
      <button id="nav-list" class="px-2 py-1 rounded transition-colors ${
        state.tab === 'list' ? 'bg-slate-100 text-slate-900 font-semibold border border-slate-300 shadow-xs' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
      }">
        Scripts <span class="desktop-only text-[10px] opacity-75">${state.scripts.length}</span>
      </button>
      <button id="nav-store" class="px-2 py-1 rounded transition-colors ${
        state.tab === 'store' ? 'bg-slate-100 text-slate-900 font-semibold border border-slate-300 shadow-xs' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
      }">
        Browse
      </button>
      <button id="nav-secrets" class="px-2 py-1 rounded transition-colors ${
        state.tab === 'secrets' ? 'bg-slate-100 text-slate-900 font-semibold border border-slate-300 shadow-xs' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
      }">
        Secrets <span class="desktop-only text-[10px] opacity-75">${Object.keys(state.secrets).length}</span>
      </button>
      <button id="nav-new" class="text-amber-900 hover:text-amber-950 font-bold px-2 py-0.5 rounded border border-amber-300 bg-amber-100 hover:bg-amber-200 transition-colors flex items-center gap-1 cursor-pointer">
        ${icon('Plus', 'w-3 h-3')} New
      </button>
    </nav>
  </header>
`;

const renderBanner = () => state.userScriptsReady ? '' : `
  <div class="bg-amber-50 border-b border-amber-200 px-3 py-2 flex items-center justify-between text-amber-900 text-xs shrink-0 gap-2">
    <div class="flex items-center gap-1.5 min-w-0">
      ${icon('AlertTriangle', 'w-4 h-4 text-amber-600 shrink-0')}
      <span class="leading-tight">
        ${isFirefox
          ? 'OpenScript needs your permission to run scripts.'
          : 'Enable <strong class="text-amber-950">"Allow User Scripts"</strong> in extension details to run scripts.'}
      </span>
    </div>
    <button id="btn-open-settings" class="bg-white hover:bg-amber-100/60 border border-amber-300 text-amber-900 px-2 py-1 rounded text-[11px] font-medium shrink-0 flex items-center gap-1 transition-colors cursor-pointer shadow-xs">
      ${isFirefox ? 'Allow' : `${icon('ExternalLink', 'w-3 h-3')} Details`}
    </button>
  </div>
`;

const renderScriptList = () => {
  const filtered = state.scripts.filter(s => 
    !state.search || 
    s.name.toLowerCase().includes(state.search.toLowerCase()) ||
    s.matches?.some(m => m.toLowerCase().includes(state.search.toLowerCase()))
  );

  return `
    <div class="flex flex-col flex-1 overflow-hidden bg-slate-50">
      <div class="p-2.5 border-b border-slate-200/90 bg-white flex items-center gap-2 shrink-0">
        <input 
          id="script-search" 
          type="text" 
          placeholder="Filter scripts or matches..." 
          value="${esc(state.search)}"
          class="bg-slate-50 border border-slate-300 text-slate-900 placeholder-slate-400 text-xs px-2.5 py-1 rounded w-full focus:outline-none focus:border-slate-500 font-mono"
        />
      </div>
      <div class="flex-1 overflow-y-auto p-2.5 space-y-2">
        ${filtered.length ? filtered.map(s => `
          <div class="bg-white border border-slate-200 shadow-xs hover:border-slate-300 rounded p-2.5 transition-all flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <button 
                  data-action="toggle" 
                  data-id="${s.id}" 
                  class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    s.enabled ? 'bg-emerald-500' : 'bg-slate-300'
                  }">
                  <span class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${
                    s.enabled ? 'translate-x-3' : 'translate-x-0'
                  }"></span>
                </button>
                <span class="font-semibold text-xs text-slate-900 truncate cursor-pointer hover:text-sky-600" data-action="edit" data-id="${s.id}">
                  ${esc(s.name)}
                </span>
                ${s.version ? `<span class="text-[9px] font-mono px-1 py-0.2 rounded bg-slate-100 text-slate-500 border border-slate-200 shrink-0">v${esc(s.version)}</span>` : ''}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button data-action="edit" data-id="${s.id}" class="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-sky-600 cursor-pointer" title="Edit Script">
                  ${icon('Pencil', 'w-3.5 h-3.5')}
                </button>
                <button data-action="delete" data-id="${s.id}" class="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-red-600 cursor-pointer" title="Delete Script">
                  ${icon('Trash2', 'w-3.5 h-3.5')}
                </button>
              </div>
            </div>
            ${s.description ? `<p class="text-[11px] text-slate-600 line-clamp-1">${esc(s.description)}</p>` : ''}
            ${s.store?.available ? `
              <button data-store="open" data-id="${esc(s.store.id)}" class="tap self-start text-[11px] font-medium px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 cursor-pointer">
                Update to v${esc(s.store.available)}
              </button>` : ''}
            <div class="flex flex-wrap gap-1 mt-0.5">
              ${(s.matches || ['*://*/*']).slice(0, 3).map(m => `
                <span class="text-[10px] font-mono px-1.5 py-0.2 bg-slate-100 text-sky-700 border border-slate-200 rounded">
                  ${esc(m)}
                </span>
              `).join('')}
              ${(s.matches?.length > 3) ? `<span class="text-[10px] font-mono text-slate-500">+${s.matches.length - 3}</span>` : ''}
            </div>
            ${s.enabled && state.buttons[s.id]?.length ? `
              <div class="flex flex-wrap gap-1 pt-1.5 border-t border-slate-100">
                ${state.buttons[s.id].map(b => `
                  <button data-action="script-button" data-id="${s.id}" data-button="${b.id}" class="text-[11px] font-medium px-2 py-0.5 rounded border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 hover:border-sky-300 cursor-pointer transition-colors max-w-full truncate">
                    ${esc(b.label)}
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `).join('') : `
          <div class="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
            ${icon('FileCode', 'w-10 h-10 text-slate-300 mb-2')}
            <p class="text-xs font-medium text-slate-700">No user scripts found</p>
            <p class="text-[11px] text-slate-500 mt-1 max-w-[240px]">Pick one from the store or write your own.</p>
            <div class="mt-4 flex gap-2">
              <button id="btn-empty-store" class="bg-slate-900 text-white hover:bg-slate-800 font-semibold text-xs px-3.5 py-1.5 rounded shadow-sm cursor-pointer transition-colors">
                Browse scripts
              </button>
              <button id="btn-empty-new" class="bg-white text-slate-700 hover:bg-slate-100 border border-slate-300 text-xs px-3.5 py-1.5 rounded cursor-pointer transition-colors">
                + New Script
              </button>
            </div>
          </div>
        `}
      </div>
      <footer class="bg-white border-t border-slate-200 px-3 py-1.5 flex items-center justify-between text-[10px] text-slate-500 shrink-0 font-mono">
        <span>${state.scripts.filter(s => s.enabled).length} active / ${state.scripts.length} total</span>
        <span>Storage: storage.local</span>
      </footer>
    </div>
  `;
};

const renderEditor = () => {
  const script = state.scripts.find(s => s.id === state.editingId);
  const code = script ? script.code : getBoilerplate();
  const runAt = getMetaRunAt(code) || script?.runAt || 'document_idle';

  return `
    <div class="flex flex-col flex-1 overflow-hidden bg-slate-50">
      <!-- Editor Textarea Area -->
      <div class="flex-1 p-2 bg-slate-100 flex flex-col min-h-0">
        <textarea
          id="editor-code"
          spellcheck="false"
          placeholder="// ==UserScript==&#10;// Paste or write script here..."
          class="flex-1 w-full p-2.5 bg-white text-slate-900 font-mono text-[11px] leading-relaxed rounded border border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none overflow-y-auto shadow-inner"
        >${esc(code)}</textarea>
      </div>

      <!-- Action Bar -->
      <div class="bg-white border-t border-slate-200 px-3 py-2 flex fit items-center justify-between gap-2 shrink-0">
        <div class="flex items-center gap-1.5">
          <button id="btn-save-script" class="bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs px-3 py-1 rounded shadow-sm cursor-pointer transition-colors">
            save script
          </button>
          <button id="btn-cancel-edit" class="bg-white hover:bg-slate-100 text-slate-700 text-xs px-2.5 py-1 rounded border border-slate-300 cursor-pointer transition-colors">
            cancel
          </button>
          <button id="btn-reset-boilerplate" class="bg-white hover:bg-slate-100 text-slate-600 text-xs px-2 py-1 rounded border border-slate-300 cursor-pointer transition-colors" title="Insert default template">
            template
          </button>
        </div>

        <div class="flex items-center gap-1.5">
          <label class="text-[10px] text-slate-500 font-mono">run-at:</label>
          <select id="run-at-select" class="bg-white border border-slate-300 text-slate-800 text-[11px] font-mono rounded px-1.5 py-1 focus:outline-none">
            <option value="document_idle" ${runAt === 'document_idle' ? 'selected' : ''}>document_idle</option>
            <option value="document_start" ${runAt === 'document_start' ? 'selected' : ''}>document_start</option>
            <option value="document_end" ${runAt === 'document_end' ? 'selected' : ''}>document_end</option>
          </select>
        </div>
      </div>

      <!-- Notice Bar -->
      <footer class="bg-slate-100 border-t border-slate-200 px-3 py-1 text-[10px] text-slate-500 font-mono shrink-0">
        notice: scripts run asynchronously with env, storage, and cached @require libraries.
      </footer>
    </div>
  `;
};

const renderSecrets = () => {
  const keys = Object.keys(state.secrets);

  return `
    <div class="flex flex-col flex-1 overflow-hidden bg-slate-50">
      <div class="p-3 border-b border-slate-200 bg-white shrink-0 shadow-xs">
        <h2 class="text-xs font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
          ${icon('Key', 'w-3.5 h-3.5 text-sky-600')} ${isAndroid ? '' : 'Synced '}Secrets / Environment Variables
        </h2>
        <p class="text-[11px] text-slate-500 leading-tight">
          Secrets are saved to <span class="text-sky-700 font-mono font-medium">storage.sync</span> and ${isAndroid ? 'stay on this device' : 'available across all devices'}.
        </p>

        <!-- Add Secret Form -->
        <div class="mt-2.5 flex items-center gap-1.5">
          <input 
            id="new-secret-key" 
            type="text" 
            placeholder="KEY (e.g. GH_PAT)" 
            value="${esc(state.newSecret || '')}"
            class="w-1/3 bg-slate-50 border border-slate-300 text-slate-900 text-xs px-2 py-1 rounded font-mono uppercase placeholder-slate-400 focus:outline-none focus:border-slate-500"
          />
          <input 
            id="new-secret-val" 
            type="text" 
            placeholder="Value..." 
            class="flex-1 bg-slate-50 border border-slate-300 text-slate-900 text-xs px-2 py-1 rounded font-mono placeholder-slate-400 focus:outline-none focus:border-slate-500"
          />
          <button id="btn-add-secret" class="bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs px-3 py-1 rounded shadow-sm shrink-0 cursor-pointer transition-colors">
            + Add
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto p-2.5 space-y-2">
        ${keys.length ? keys.map(k => {
          const isRevealed = state.revealedSecrets.has(k);
          const val = state.secrets[k];
          return `
            <div class="bg-white border border-slate-200 shadow-xs rounded p-2 flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0 flex-1">
                <span class="font-mono font-semibold text-xs text-sky-700 shrink-0">${k}</span>
                <span class="text-slate-400 text-xs shrink-0">=</span>
                <span class="font-mono text-xs text-slate-700 truncate select-all">
                  ${isRevealed ? esc(val) : '••••••••••••'}
                </span>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button data-action="toggle-secret" data-key="${k}" class="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-slate-800 cursor-pointer" title="${isRevealed ? 'Hide' : 'Reveal'}">
                  ${icon(isRevealed ? 'EyeOff' : 'Eye', 'w-3.5 h-3.5')}
                </button>
                <button data-action="copy-secret" data-key="${k}" class="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-sky-600 cursor-pointer" title="Copy Value">
                  ${icon('Copy', 'w-3.5 h-3.5')}
                </button>
                <button data-action="delete-secret" data-key="${k}" class="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-red-600 cursor-pointer" title="Delete Secret">
                  ${icon('Trash2', 'w-3.5 h-3.5')}
                </button>
              </div>
            </div>
          `;
        }).join('') : `
          <div class="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
            ${icon('Key', 'w-8 h-8 text-slate-300 mb-2')}
            <p class="text-xs font-medium text-slate-700">No secrets configured</p>
            <p class="text-[11px] text-slate-500 mt-1 max-w-[240px]">Add API tokens or credentials (like GH_PAT) here. A script can only read the ones it lists.</p>
          </div>
        `}

        <div class="mt-4 p-2.5 bg-white border border-slate-200 rounded shadow-xs">
          <p class="text-[11px] text-slate-600 font-semibold mb-1">Code usage in scripts:</p>
          <pre class="bg-slate-100 p-2 rounded text-[10px] font-mono text-emerald-800 border border-slate-200/80 overflow-x-auto">// @secret       GH_PAT  - Required
// @secret       [GH_PAT]  - Optional
// @secret       [GH_PAT=value]  - Optional, with a default

const token = env.GH_PAT;</pre>
          <p class="text-[11px] text-slate-600 mt-1">A script can only read the secrets it lists.</p>
        </div>
      </div>

      <footer class="bg-white border-t border-slate-200 px-3 py-1.5 flex items-center justify-between text-[10px] text-slate-500 shrink-0 font-mono">
        <span>${keys.length} secrets stored</span>
        <span>Storage: storage.sync</span>
      </footer>
    </div>
  `;
};

// Main Render
const scrolls = {};
let view = '';
const render = () => {
  if ($('#scroll')) scrolls[view] = $('#scroll').scrollTop;
  view = `${state.tab}/${state.store.id}`;
  let content = '';
  if (state.tab === 'list') content = renderScriptList();
  else if (state.tab === 'editor') content = renderEditor();
  else if (state.tab === 'secrets') content = renderSecrets();
  else if (state.tab === 'store') content = renderStore(state);

  app.innerHTML = `
    ${renderHeader()}
    ${renderBanner()}
    ${content}
    <div id="toast" class="hidden"></div>
  `;

  renderIcons();
  bindEvents();
  if ($('#scroll')) $('#scroll').scrollTop = scrolls[view] || 0;
};

// Event Bindings
const bindEvents = () => {
  // Navigation
  $('#nav-brand')?.addEventListener('click', () => setTab('list'));
  $('#nav-list')?.addEventListener('click', () => setTab('list'));
  $('#nav-secrets')?.addEventListener('click', () => setTab('secrets'));
  $('#nav-store')?.addEventListener('click', () => openStore());
  $('#btn-empty-store')?.addEventListener('click', () => openStore());
  $('#nav-new')?.addEventListener('click', () => setTab('editor', null));
  $('#btn-empty-new')?.addEventListener('click', () => setTab('editor', null));

  // Banner settings button
  $('#btn-open-settings')?.addEventListener('click', async () => {
    if (isFirefox) {
      await chrome.permissions.request({ permissions: ['userScripts'] });
      return refreshReady();
    }
    const extUrl = `chrome://extensions/?id=${chrome.runtime.id}`;
    try {
      await chrome.tabs.create({ url: extUrl });
    } catch {
      await navigator.clipboard.writeText(extUrl);
      showToast('Copied extension URL to clipboard!');
    }
  });

  // Search
  const searchInput = $('#script-search');
  if (searchInput) {
    searchInput.addEventListener('input', e => {
      state.search = e.target.value;
      // Re-render only script list body or re-render
      render();
      const el = $('#script-search');
      if (el) {
        el.focus();
        el.selectionStart = el.selectionEnd = el.value.length;
      }
    });
  }

  $('#store-search')?.addEventListener('input', e => {
    state.store.search = e.target.value;
    render();
    const el = $('#store-search');
    el.focus();
    el.selectionStart = el.selectionEnd = el.value.length;
  });
  app.querySelectorAll('[data-store]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      storeActions[btn.dataset.store](btn.dataset.id);
    });
  });

  // Script List Actions (delegated)
  app.querySelectorAll('[data-action="toggle"]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      toggleScript(btn.dataset.id);
    });
  });

  app.querySelectorAll('[data-action="edit"]').forEach(btn => {
    btn.addEventListener('click', () => setTab('editor', btn.dataset.id));
  });

  app.querySelectorAll('[data-action="script-button"]').forEach(btn => {
    btn.addEventListener('click', () => runButton(btn.dataset.id, +btn.dataset.button));
  });

  app.querySelectorAll('[data-action="delete"]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      deleteScript(btn.dataset.id);
    });
  });

  // Editor Actions
  $('#btn-save-script')?.addEventListener('click', saveCurrentScript);
  $('#btn-cancel-edit')?.addEventListener('click', () => setTab('list'));
  $('#btn-reset-boilerplate')?.addEventListener('click', () => {
    const el = $('#editor-code');
    if (el && confirm('Reset code to default boilerplate?')) {
      el.value = getBoilerplate();
      const sel = $('#run-at-select');
      const script = state.scripts.find(s => s.id === state.editingId);
      if (sel) sel.value = script?.runAt || 'document_idle';
    }
  });

  // Tab key indent & metadata sync in editor
  const textarea = $('#editor-code');
  if (textarea) {
    textarea.addEventListener('input', () => {
      const metaRunAt = getMetaRunAt(textarea.value);
      const sel = $('#run-at-select');
      if (sel && metaRunAt) sel.value = metaRunAt;
    });

    textarea.addEventListener('keydown', e => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        textarea.value = textarea.value.substring(0, start) + '  ' + textarea.value.substring(end);
        textarea.selectionStart = textarea.selectionEnd = start + 2;
      }
    });
  }

  // Secrets Actions
  $('#btn-add-secret')?.addEventListener('click', () => {
    const k = $('#new-secret-key')?.value || '';
    const v = $('#new-secret-val')?.value || '';
    addSecret(k, v);
  });

  app.querySelectorAll('[data-action="toggle-secret"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.key;
      if (state.revealedSecrets.has(k)) state.revealedSecrets.delete(k);
      else state.revealedSecrets.add(k);
      render();
    });
  });

  app.querySelectorAll('[data-action="copy-secret"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = state.secrets[btn.dataset.key] || '';
      navigator.clipboard.writeText(val);
      showToast('Copied to clipboard');
    });
  });

  app.querySelectorAll('[data-action="delete-secret"]').forEach(btn => {
    btn.addEventListener('click', () => removeSecret(btn.dataset.key));
  });
};

// Start
init();

// Auto re-check when returning to popup after toggling setting
const refreshReady = async () => {
  const ready = await isUserScriptsAvailable();
  if (ready !== state.userScriptsReady) {
    state.userScriptsReady = ready;
    if (ready) await syncScripts(false);
    render();
  }
};
window.addEventListener('focus', refreshReady);
