import fs from 'fs';
import { createHmac, randomUUID } from 'crypto';

const { FIREFOX_JWT_ISSUER: iss, FIREFOX_JWT_SECRET: secret } = process.env;
if (!iss || !secret) {
  console.error('Missing Firefox add-on store credentials in environment variables.');
  process.exit(1);
}

const REPO = 'https://github.com/GetOpenScript/OpenScript';
const ZIP = 'openscript-firefox.zip';
const SOURCE = 'openscript-source.zip'; // git archive -o openscript-source.zip HEAD
const manifest = JSON.parse(fs.readFileSync('dist/manifest.json', 'utf8'));
const { id } = manifest.browser_specific_settings.gecko;

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = () => {
  const iat = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss, jti: randomUUID(), iat, exp: iat + 240 })}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
};
const api = async (method, path, body) => {
  const form = body instanceof FormData;
  const res = await fetch(`https://addons.mozilla.org/api/v5/addons/${path}`, {
    method,
    headers: { Authorization: `JWT ${jwt()}`, ...(body && !form && { 'Content-Type': 'application/json' }) },
    body: form || !body ? body : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${text}`);
  return text && JSON.parse(text);
};
const form = fields => Object.entries(fields).reduce((f, [k, v]) =>
  (v.path ? f.append(k, new Blob([fs.readFileSync(v.path)], { type: v.type }), v.path.split('/').pop()) : f.append(k, v), f), new FormData());
const zip = path => ({ path, type: 'application/zip' });

console.log(`1. Uploading ${ZIP}...`);
let upload = await api('POST', 'upload/', form({ upload: zip(ZIP), channel: 'listed' }));
for (let i = 0; !upload.processed && i < 60; i++) {
  await new Promise(r => setTimeout(r, 5000));
  upload = await api('GET', `upload/${upload.uuid}/`);
}
for (const m of upload.validation?.messages || []) console.log(`  ${m.type}: ${m.message} ${m.file || ''}:${m.line || ''}`);
if (!upload.valid) throw new Error('Validation failed');
if (process.argv.includes('--check')) process.exit();

console.log(`2. Submitting ${id} ${manifest.version}...`);
const addon = await api('PUT', `addon/${encodeURIComponent(id)}/`, {
  slug: 'openscript',
  categories: ['web-development'],
  summary: { 'en-US': manifest.description },
  description: { 'en-US': REPO },
  homepage: { 'en-US': REPO },
  version: {
    upload: upload.uuid,
    custom_license: { name: { 'en-US': 'WTFPL' }, text: { 'en-US': fs.readFileSync('LICENSE', 'utf8') } },
    compatibility: ['firefox', 'android'],
  },
});
const version = (await api('GET', `addon/${addon.id}/versions/?filter=all_with_unlisted`)).results
  .find(v => v.version === manifest.version);

console.log('3. Attaching source and reviewer notes...');
await api('PATCH', `addon/${addon.id}/versions/${version.id}/`, form({ source: zip(SOURCE) }));
await api('PATCH', `addon/${addon.id}/versions/${version.id}/`, {
  approval_notes: `User script manager. Build: Node ${fs.readFileSync('.node-version', 'utf8').trim()}, then "npm ci && npm run zip:firefox"; output is in dist/. Same source: ${REPO}. The Browse tab lists user scripts from https://github.com/GetOpenScript/Store. The user installs each with a click, and they only run through the userScripts API. Installed ones update from that repo every 6 hours; each has a switch to turn this off, and updates that add a site, library or secret wait for the user.`,
});
await api('PATCH', `addon/${addon.id}/`, form({ icon: { path: 'public/icons/icon-128.png', type: 'image/png' } }));
console.log('4. Replacing the listing images...');
const { previews } = await api('GET', `addon/${addon.id}/`);
for (const [position, name] of ['browse', 'script-page', 'scripts', 'secrets'].entries())
  await api('POST', `addon/${addon.id}/previews/`, form({ image: { path: `public/store-${name}-1280x800.png`, type: 'image/png' }, position }));
for (const { id } of previews) await api('DELETE', `addon/${addon.id}/previews/${id}/`);
console.log(`✓ Submitted: ${addon.url} (${addon.status}, version ${version.file.status})`);
