// Parse OpenScript's deliberately small metadata format.

const SINGLE_KEYS = new Set(['name', 'version', 'description', 'run-at']);
const MULTI_KEYS = new Set(['match', 'require']);
const RUN_AT_OPTIONS = new Set(['document_start', 'document_end', 'document_idle']);

export const getMetaRunAt = code => {
  const block = code.match(/\/\/ ==UserScript==([\s\S]*?)\/\/ ==\/UserScript==/)?.[1] || '';
  const val = block.match(/\/\/\s*@run-at\s+([\w-]+)/i)?.[1]?.toLowerCase().replace('-', '_');
  return RUN_AT_OPTIONS.has(val) ? val : null;
};

// "NAME - text" is required, "[NAME] - text" is optional, "[NAME=value] - text" has a default
const parseSecret = line => {
  const [, required, key = required, fallback = '', description = ''] = line.match(
    /^(?:(\w+)|\[(\w+)(?:=([^\]]*))?\])(?:\s+-\s+(.*))?$/,
  ) || [];
  return key ? [{ key: key.toUpperCase(), optional: !required, default: fallback.trim(), description: description.trim() }] : [];
};

export const parseMeta = code => {
  const block = code.match(/\/\/ ==UserScript==([\s\S]*?)\/\/ ==\/UserScript==/)?.[1] || '';
  const meta = { match: [], require: [], secret: [] };

  for (const line of block.split('\n')) {
    const m = line.match(/\/\/\s*@([\w-]+)\s+(.*)/);
    if (!m) continue;
    const [, rawK, rawV] = m;
    const k = rawK.trim().toLowerCase();
    const v = rawV.trim();

    if (k === 'secret') meta.secret.push(...parseSecret(v));
    else if (MULTI_KEYS.has(k)) meta[k].push(v);
    else if (SINGLE_KEYS.has(k)) meta[k] = v;
  }

  return {
    name: meta.name || 'Untitled Script',
    version: meta.version || '',
    description: meta.description || '',
    matches: meta.match.length ? meta.match : ['*://*/*'],
    runAt: (meta['run-at'] || 'document_idle').replace('-', '_'),
    requires: meta.require,
    secrets: meta.secret,
  };
};

export const normalizeMatch = pattern => {
  let p = pattern.trim();
  if (!p) return '*://*/*';
  if (/^https?:\/\/[^/]+$/.test(p)) p += '/*';
  if (!/^[a-z*]+:\/\//i.test(p)) p = `*://${p}`;
  return p;
};

export const getBoilerplate = (name = 'New Userscript') => 
`// ==UserScript==
// @name         ${name}
// @match        *://*/*
// ==/UserScript==

console.log('Running on', location.hostname);
`;
