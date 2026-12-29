import { VERSION } from '../version.js';

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export const footer = (left, right = '') => `
  <footer class="bg-white border-t border-slate-200 px-3 py-1.5 flex items-center gap-3 text-[10px] text-slate-500 shrink-0 font-mono">
    <span class="flex-1">${left}</span>
    <span>${right}</span>
    <span class="text-sky-700">v${VERSION}</span>
  </footer>`;
