// Store READMEs are other people's text: render them, then keep only harmless HTML.

import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { STORE_URL, STORE_PAGE } from './store.js';

const resolve = (value, base) => {
  try {
    return new URL(value, `${base}/`).href;
  } catch {
    return '';
  }
};

export const renderReadme = (id, text) => {
  const dir = `scripts/${id}`;
  const fixUrls = node => {
    if (node.tagName === 'IMG') {
      // Images only load from the store, so a README can't be used to track who opens it
      const src = resolve(node.getAttribute('src'), `${STORE_URL}/${dir}`);
      src.startsWith(`${STORE_URL}/`) ? node.setAttribute('src', src) : node.remove();
    }
    if (node.tagName === 'A') {
      const raw = node.getAttribute('href') || '';
      const href = resolve(raw, `${STORE_PAGE}/${dir}`);
      if (!raw || raw.startsWith('#') || !/^https?:/.test(href)) return node.removeAttribute('href');
      node.setAttribute('href', href);
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  };
  DOMPurify.addHook('afterSanitizeAttributes', fixUrls);
  try {
    return DOMPurify.sanitize(marked.parse(text.replace(/^\s*# .*\n/, '')), {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'video', 'audio', 'picture', 'source'],
      FORBID_ATTR: ['style', 'class', 'id', 'name', 'srcset', 'background'],
      ALLOW_DATA_ATTR: false,
    });
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes');
  }
};
