import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseMeta } from '../src/utils/parser.js';
import { buildScriptCode, scopeSecrets } from '../src/utils/userScripts.js';
import { addedAccess, isNewer, fetchIndex, installStoreScript, checkStoreUpdates, markEdited } from '../src/utils/store.js';

const source = (version, { lines = [], body = `console.log('${version}')` } = {}) => `// ==UserScript==
// @name         Demo
// @version      ${version}
// @match        https://github.com/*
${lines.map(l => `// ${l}\n`).join('')}// ==/UserScript==

${body}
`;
const entryFor = code => {
  const { name, version, description, matches, requires, secrets } = parseMeta(code);
  return { id: 'demo', name, version, description, matches, requires, secrets, hash: createHash('sha256').update(code).digest('hex') };
};

const setup = scripts => {
  const data = { scripts };
  const store = { code: '', entries: [], requests: [], onCode: () => {} };
  globalThis.chrome = { storage: { local: {
    get: async key => structuredClone({ [key]: data[key] }),
    set: async values => Object.assign(data, structuredClone(values)),
  } } };
  globalThis.fetch = async url => {
    store.requests.push(url);
    if (url.endsWith('index.json')) return new Response(JSON.stringify({ schema: 1, scripts: store.entries }));
    store.onCode();
    return new Response(store.code);
  };
  const publish = code => Object.assign(store, { code, entries: [entryFor(code)] }).entries[0];
  return { data, store, publish };
};
const original = { chrome: globalThis.chrome, fetch: globalThis.fetch };
test.afterEach(() => Object.assign(globalThis, original));

test('@secret is required, [optional], or [optional=default]', () => {
  const { secrets } = parseMeta(source('1.0.0', { lines: [
    '@secret  SURREAL_URL             - Your server', '@secret  [gh_pat]  - Private - repos', '@secret  [NS=openscript]',
    '@secret  TOKEN', '@secret  !bad', '@secret  [OPEN - x', '@secret  OLD optional  Old style',
  ] }));
  assert.deepEqual(secrets, [
    { key: 'SURREAL_URL', optional: false, default: '', description: 'Your server' },
    { key: 'GH_PAT', optional: true, default: '', description: 'Private - repos' },
    { key: 'NS', optional: true, default: 'openscript', description: '' },
    { key: 'TOKEN', optional: false, default: '', description: '' },
  ]);
});

test('scripts receive only the secrets they declare, or their defaults', () => {
  const secrets = { GH_PAT: 'gh-value', SURREAL_PASS: 'db-value', DB: 'mine' };
  const code = source('1.0.0', { lines: ['@secret [GH_PAT]', '@secret MISSING', '@secret [NS=openscript]', '@secret [DB=notes]', '@secret toString'] });
  assert.deepEqual(scopeSecrets({ code }, secrets), { GH_PAT: 'gh-value', NS: 'openscript', DB: 'mine' });
  assert.deepEqual(scopeSecrets({ code: source('1.0.0') }, secrets), {});
  const built = buildScriptCode({ code }, secrets);
  assert.ok(built.includes('gh-value') && !built.includes('db-value'));
});

test('version and access comparisons', () => {
  assert.ok(isNewer('1.10.0', '1.9.9') && isNewer('2', '1.9') && isNewer('1.0.1', '1.0'));
  assert.ok(!isNewer('1.0.0', '1.0') && !isNewer('1.0.0', '1.0.1'));
  const now = { matches: ['https://github.com'], secrets: [{ key: 'A' }] };
  assert.deepEqual(addedAccess(now, { matches: ['https://github.com/*'], secrets: [{ key: 'A' }] }), []);
  assert.deepEqual(addedAccess(now, { matches: ['*://*/*'], requires: ['https://x/y.js'], secrets: [{ key: 'B' }] }),
    ['*://*/*', 'https://x/y.js', 'B']);
});

test('the index drops unsafe ids and refuses unknown formats', async () => {
  const { store } = setup([]);
  store.entries = [{ id: 'ok-1' }, { id: '../evil' }, {}];
  assert.deepEqual((await fetchIndex()).map(e => e.id), ['ok-1']);
  globalThis.fetch = async () => new Response('{"schema":2,"scripts":[]}');
  await assert.rejects(fetchIndex(), /newer OpenScript/);
});

test('installing checks the hash and the listing', async () => {
  const { data, store, publish } = setup([]);
  const entry = publish(source('1.0.0', { lines: ['@secret GH_PAT'] }));
  await assert.rejects(installStoreScript({ ...entry, hash: 'x' }), /does not match the store index/);
  await assert.rejects(installStoreScript({ ...entry, secrets: [] }), /does not match its store listing/);
  await assert.rejects(installStoreScript({ ...entry, matches: ['https://example.com/*'] }), /store listing/);
  assert.deepEqual(data.scripts, []);
  await installStoreScript(entry);
  assert.equal(data.scripts[0].code, store.code);
  assert.deepEqual(data.scripts[0].store, { id: 'demo', version: '1.0.0', hash: entry.hash, autoUpdate: true });
});

test('installing over a pasted copy keeps its id, storage token and enabled state', async () => {
  const { data, publish } = setup([{ id: 'mine', name: 'Demo', code: 'old', enabled: false, storageToken: 't' }]);
  await installStoreScript(publish(source('1.0.0')), { replaceId: 'mine' });
  assert.equal(data.scripts.length, 1);
  const [{ id, enabled, storageToken, store }] = data.scripts;
  assert.deepEqual([id, enabled, storageToken, store.autoUpdate], ['mine', false, 't', true]);
});

const installed = async (options, first = source('1.0.0')) => {
  const env = setup([]);
  await installStoreScript(env.publish(first), options);
  return env;
};

test('auto-update applies a newer version and never goes back', async () => {
  const { data, publish } = await installed({ autoUpdate: true });
  publish(source('1.1.0'));
  assert.equal(await checkStoreUpdates(), true);
  assert.equal(data.scripts[0].version, '1.1.0');
  assert.equal(data.scripts[0].store.autoUpdate, true);
  publish(source('1.0.5'));
  assert.equal(await checkStoreUpdates(), false);
  assert.equal(data.scripts[0].version, '1.1.0');
});

test('updates wait when auto-update is off, access grows, or the script was edited', async () => {
  for (const [options, next, edit] of [
    [{ autoUpdate: false }, source('1.1.0')],
    [{ autoUpdate: true }, source('1.1.0', { lines: ['@secret GH_PAT'] })],
    [{ autoUpdate: true }, source('1.1.0', { lines: ['@match *://*/*'] })],
    [{ autoUpdate: true }, source('1.1.0', { lines: ['@require https://cdn.example/a@1.0.0.js'] })],
    [{ autoUpdate: true }, source('1.1.0'), true],
  ]) {
    const { data, publish } = await installed(options);
    if (edit) data.scripts[0].store = markEdited(data.scripts[0].store);
    publish(next);
    assert.equal(await checkStoreUpdates(), false);
    assert.equal(data.scripts[0].version, '1.0.0');
    assert.equal(data.scripts[0].store.available, '1.1.0');
  }
});

test('a script removed or edited during the download stays that way', async () => {
  for (const change of [scripts => scripts.pop(), scripts => { scripts[0].store = markEdited(scripts[0].store); }]) {
    const { data, store, publish } = await installed({ autoUpdate: true });
    publish(source('1.1.0'));
    store.onCode = () => change(data.scripts);
    assert.equal(await checkStoreUpdates(), false);
    assert.ok(!data.scripts.length || data.scripts[0].version === '1.0.0');
  }
});

test('an edited script updates again once auto-update is back on', async () => {
  const { data, publish } = await installed();
  data.scripts[0].store = { ...markEdited(data.scripts[0].store), autoUpdate: true, resume: false };
  publish(source('1.1.0'));
  assert.equal(await checkStoreUpdates(), true);
  assert.equal(data.scripts[0].version, '1.1.0');
  assert.equal(data.scripts[0].store.edited, undefined);
});

test('replacing edits by hand restores the auto-update choice from before them', async () => {
  for (const autoUpdate of [true, false]) {
    const { data, store } = await installed({ autoUpdate });
    data.scripts[0].store = markEdited(markEdited(data.scripts[0].store));
    assert.equal(data.scripts[0].store.autoUpdate, false);
    await installStoreScript(store.entries[0]);
    assert.equal(data.scripts[0].store.autoUpdate, autoUpdate);
  }
});

test('nothing is requested when no store script is installed', async () => {
  const { store } = setup([{ id: 'mine', name: 'Mine', code: 'x' }]);
  assert.equal(await checkStoreUpdates(), false);
  assert.deepEqual(store.requests, []);
});
