// Templates for the Browse tab: the script list and a script's own page.

import { esc, footer } from './utils/html.js';
import { icon } from './utils/icons.js';
import { addedAccess, isNewer, STORE_PAGE } from './utils/store.js';
import { parseMeta } from './utils/parser.js';

const PRIMARY = 'tap bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs px-3 py-1 rounded-sm shadow-xs cursor-pointer transition-colors shrink-0 disabled:opacity-60';
const PLAIN = 'tap bg-white hover:bg-slate-100 text-slate-700 text-xs px-2.5 py-1 rounded-sm border border-slate-300 cursor-pointer transition-colors shrink-0';
const CHIP = 'text-[10px] font-mono px-1.5 bg-slate-100 text-sky-700 border border-slate-200 rounded-sm break-all';

export const installedOf = (state, entry) => state.scripts.find(s => s.store?.id === entry.id);
export const pastedCopyOf = (state, entry) =>
  !installedOf(state, entry) && state.scripts.find(s => !s.store && s.name === entry.name);
const updateFor = (script, entry) => script && isNewer(entry.version, script.store.version);

const chips = values => values.map(v => `<span class="${CHIP}">${esc(v)}</span>`).join('');

const installButton = (state, entry) => {
  const script = installedOf(state, entry);
  const busy = state.store.busy === entry.id;
  const label = !script ? 'Install' : updateFor(script, entry) ? 'Update' : '';
  return label
    ? `<button data-store="install" data-id="${entry.id}" class="${PRIMARY}" ${busy ? 'disabled' : ''}>${busy ? 'Working…' : label}</button>`
    : `<span class="text-[11px] font-medium text-emerald-700 flex items-center gap-1 shrink-0">${icon('Check', 'w-3 h-3')} Installed</span>`;
};

// The one mark a store script has in the Scripts tab: its update state, which opens its store page
export const storeTag = ({ available, edited, autoUpdate, resume, id }) => {
  const updates = autoUpdate ? 'Auto-updates' : resume ? 'Updates paused' : 'Updates off';
  const label = available ? `Update to v${esc(available)}` : edited ? `Edited, ${updates.toLowerCase()}` : updates;
  return `<button data-store="open" data-id="${esc(id)}" title="Open its store page" class="text-[10px] px-1.5 rounded-sm border inline-flex items-center gap-1 cursor-pointer ${
    available ? 'font-medium bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100' : 'bg-white text-slate-500 border-slate-200 hover:text-sky-700 hover:border-slate-300'
  }">${icon('Store', 'w-2.5 h-2.5')} ${label}</button>`;
};

const secretBadge = ({ secrets }) => {
  const required = secrets.filter(s => !s.optional).length;
  if (!secrets.length) return '';
  return `<span class="text-[10px] px-1.5 rounded-sm border flex items-center gap-1 ${
    required ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-slate-100 text-slate-600 border-slate-200'
  }">${icon('Key', 'w-2.5 h-2.5')} ${required ? `Needs ${required} secret${required > 1 ? 's' : ''}` : 'Optional secret'}</span>`;
};

const message = (title, text, button = '') => `
  <div class="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
    ${icon('Package', 'w-10 h-10 text-slate-300 mb-2')}
    <p class="text-xs font-medium text-slate-700">${title}</p>
    <p class="text-[11px] text-slate-500 mt-1 max-w-[260px]">${text}</p>
    ${button}
  </div>`;

const renderCards = state => {
  const { index, error, search } = state.store;
  if (error) return message('Could not open the store', esc(error), `<button data-store="reload" class="${PLAIN} mt-4">Try again</button>`);
  if (!index) return message('Loading scripts…', '');
  const q = search.toLowerCase();
  const found = index.filter(s => [s.name, s.description, ...s.matches].some(t => t.toLowerCase().includes(q)));
  if (!found.length) return message('No scripts found', 'Try another word or a site name.');
  return found.map(s => `
    <div data-store="open" data-id="${s.id}" class="bg-white border border-slate-200 hover:border-slate-300 rounded-sm p-2.5 flex flex-col gap-1.5 cursor-pointer">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <button data-store="open" data-id="${s.id}" class="font-semibold text-xs text-slate-900 truncate hover:text-sky-600">${esc(s.name)}</button>
          <span class="text-[9px] font-mono px-1 rounded-sm bg-slate-100 text-slate-500 border border-slate-200 shrink-0">v${esc(s.version)}</span>
        </div>
        ${installButton(state, s)}
      </div>
      <p class="text-[11px] text-slate-600 line-clamp-2">${esc(s.description)}</p>
      <div class="flex flex-wrap gap-1">${chips(s.matches.slice(0, 3))}${secretBadge(s)}</div>
    </div>`).join('');
};

const renderList = state => `
  <div class="p-2.5 border-b border-slate-200/90 bg-white shrink-0">
    <input id="store-search" type="text" placeholder="Search scripts or sites..." value="${esc(state.store.search)}"
      class="bg-slate-50 border border-slate-300 text-slate-900 placeholder-slate-400 text-xs px-2.5 py-1 rounded-sm w-full focus:outline-hidden focus:border-slate-500 font-mono" />
  </div>
  <div id="scroll" class="flex-1 overflow-y-auto p-2.5 space-y-2">${renderCards(state)}</div>
  ${footer(`${state.store.index?.length ?? 0} scripts`,
    `<a href="${STORE_PAGE}" target="_blank" rel="noopener noreferrer" class="hover:text-sky-700">GetOpenScript/Store</a>`)}`;

const notice = html => `<div class="bg-amber-50 border border-amber-200 text-amber-950 rounded-sm p-2 text-[11px] leading-snug">${html}</div>`;

const renderNotices = (state, entry, script) => {
  const copy = pastedCopyOf(state, entry);
  const added = updateFor(script, entry) ? addedAccess(parseMeta(script.code), entry) : [];
  return [
    copy && notice('You already have your own copy of this script. Installing replaces its code and keeps its saved data.'),
    added.length && notice(`Version ${esc(entry.version)} asks for something new, so it waits for you:
      <span class="flex flex-wrap gap-1 mt-1">${chips(added)}</span>`),
    script?.store.edited && notice(`${script.store.autoUpdate
      ? 'You edited this script. The next update will replace your edits.'
      : 'You edited this script, so auto-update is off. If you turn it on, the next update replaces your edits.'}
      <button data-store="restore" data-id="${entry.id}" class="tap underline font-medium cursor-pointer">Restore the store version</button>`),
  ].filter(Boolean).join('');
};

const heading = text => `<h2 class="text-[11px] font-semibold text-slate-800">${text}</h2>`;

const renderSecrets = (state, { secrets }) => !secrets.length
  ? `${heading('Secrets')}<p class="text-[11px] text-slate-600">None. This script can't read any of your secrets.</p>`
  : `${heading('Secrets')}
    <p class="text-[11px] text-slate-600">This script can only read the ones listed here.</p>
    <div class="border border-slate-200 rounded-sm divide-y divide-slate-200">
      ${secrets.map(({ key, optional, default: fallback, description }) => `
        <div class="flex items-center justify-between gap-2 px-2 py-1.5">
          <div class="min-w-0">
            <span class="font-mono font-semibold text-[11px] text-sky-700 break-all">${esc(key)}</span>
            <span class="text-[10px] text-slate-500">${optional ? 'optional' : 'required'}</span>
            ${fallback ? `<span class="${CHIP}">default: ${esc(fallback)}</span>` : ''}
            ${description ? `<p class="text-[11px] text-slate-600 leading-snug">${esc(description)}</p>` : ''}
          </div>
          ${state.secrets[key]
            ? `<span class="text-[11px] font-medium text-emerald-700 flex items-center gap-1 shrink-0">${icon('Check', 'w-3 h-3')} Set</span>`
            : `<button data-store="secret" data-id="${esc(key)}" class="${PLAIN}">Add</button>`}
        </div>`).join('')}
    </div>`;

const renderAutoUpdate = (entry, on) => `
  <button data-store="auto" data-id="${entry.id}" role="switch" aria-checked="${on}" class="tap w-full flex items-center justify-between gap-3 text-left cursor-pointer">
    <span>
      <span class="block text-[11px] font-semibold text-slate-800">Auto-update</span>
      <span class="block text-[11px] text-slate-600 leading-snug">Updates that need a new site, library or secret still wait for you.</span>
    </span>
    <span class="inline-flex h-4 w-7 shrink-0 rounded-full border-2 border-transparent transition-colors ${on ? 'bg-emerald-500' : 'bg-slate-300'}">
      <span class="h-3 w-3 rounded-full bg-white shadow-sm transition ${on ? 'translate-x-3' : ''}"></span>
    </span>
  </button>`;

const renderPage = (state, entry) => {
  const script = installedOf(state, entry);
  const readme = state.store.readmes[entry.id];
  return `
    <div class="bg-white border-b border-slate-200 px-2.5 py-2 flex items-center gap-2 shrink-0">
      <button data-store="back" class="p-1 hover:bg-slate-100 rounded-sm text-slate-600 cursor-pointer" title="Back">${icon('ArrowLeft', 'w-4 h-4')}</button>
      <div class="min-w-0 flex-1">
        <h1 class="font-semibold text-xs text-slate-900 leading-tight">${esc(entry.name)}</h1>
        <span class="text-[10px] font-mono text-slate-500">${updateFor(script, entry) ? `v${esc(script.store.version)} → ` : ''}v${esc(entry.version)}</span>
      </div>
      ${script ? `<button data-store="remove" data-id="${entry.id}" class="${PLAIN}">Remove</button>` : ''}
      ${installButton(state, entry)}
    </div>
    <div id="scroll" class="flex-1 overflow-y-auto bg-white">
      <div class="p-3 space-y-2.5 border-b border-slate-200">
        ${renderNotices(state, entry, script)}
        ${heading('Runs on')}
        <div class="flex flex-wrap gap-1">${chips(entry.matches)}</div>
        ${entry.requires.length ? `${heading('Libraries')}<div class="flex flex-wrap gap-1">${chips(entry.requires)}</div>` : ''}
        ${renderSecrets(state, entry)}
        ${renderAutoUpdate(entry, script ? script.store.autoUpdate : state.store.auto[entry.id] ?? true)}
      </div>
      <div class="md p-3">${readme ?? '<p>Loading README…</p>'}</div>
      <a href="${STORE_PAGE}/scripts/${entry.id}/script.os.js" target="_blank" rel="noopener noreferrer" class="tap mx-3 mb-3 text-[11px] text-sky-700 hover:underline inline-flex items-center gap-1">${icon('ExternalLink', 'w-3 h-3')} Read the code on GitHub</a>
    </div>`;
};

export const renderStore = state => {
  const entry = state.store.index?.find(s => s.id === state.store.id);
  return `<div class="flex flex-col flex-1 overflow-hidden bg-slate-50">${entry ? renderPage(state, entry) : renderList(state)}</div>`;
};
