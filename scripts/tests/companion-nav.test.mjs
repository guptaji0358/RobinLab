// W2: RLNav.shouldIntercept decides which clicks the in-page nav takes over.
// companion-nav.js is a browser script, so it is loaded into a vm with stubs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'root', 'js', 'companion-nav.js'), 'utf8');

const win = {
  RLPage: { hold() {}, swap() {}, register() {} },
  fetch() {}, DOMParser: function () {},
  history: { replaceState() {}, pushState() {} },
  addEventListener() {},
};
const doc = { addEventListener() {}, scripts: [], querySelector() { return null; } };
const loc = new URL('https://example.test/music');
const ctx = vm.createContext({
  window: win, document: doc, location: loc, history: win.history, URL, console, DOMParser: win.DOMParser, fetch: win.fetch,
});
win.location = loc; win.document = doc;
vm.runInContext(src, ctx);
const { shouldIntercept } = win.RLNav;

const here0 = new URL('https://example.test/music');
// Build a minimal anchor-like object and a click event.
function link(href, extra = {}) { return Object.assign({ href: new URL(href, here0).href, getAttribute: (n) => (n === 'href' ? href : null), hasAttribute: () => false, target: '' }, extra); }
function click(over = {}) { return Object.assign({ defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, over); }

test('plain left-click on a route link is intercepted', () => {
  assert.equal(shouldIntercept(click(), link('/skills'), here0), true);
  assert.equal(shouldIntercept(click(), link('/'), here0), true);
  assert.equal(shouldIntercept(click(), link('/music.html'), here0), true);
});

test('modifier keys, other buttons and prevented clicks are left to the browser', () => {
  const a = link('/skills');
  assert.equal(shouldIntercept(click({ ctrlKey: true }), a, here0), false);
  assert.equal(shouldIntercept(click({ metaKey: true }), a, here0), false);
  assert.equal(shouldIntercept(click({ shiftKey: true }), a, here0), false);
  assert.equal(shouldIntercept(click({ altKey: true }), a, here0), false);
  assert.equal(shouldIntercept(click({ button: 1 }), a, here0), false);
  assert.equal(shouldIntercept(click({ defaultPrevented: true }), a, here0), false);
});

test('links that open elsewhere or download are not intercepted', () => {
  assert.equal(shouldIntercept(click(), link('/skills', { target: '_blank' }), here0), false);
  assert.equal(shouldIntercept(click(), link('/skills', { target: '_self' }), here0), true);
  assert.equal(shouldIntercept(click(), link('/skills', { hasAttribute: (n) => n === 'download' }), here0), false);
});

test('other origins and unknown routes are not intercepted', () => {
  assert.equal(shouldIntercept(click(), link('https://other.test/skills'), here0), false);
  assert.equal(shouldIntercept(click(), link('/projects/Motiva/index.html'), here0), false);
  assert.equal(shouldIntercept(click(), link('/collection'), here0), false);
});

test('same-page hash links are left to the browser; other-route hashes are intercepted', () => {
  const here1 = new URL('https://example.test/');
  assert.equal(shouldIntercept(click(), link('/#about', {}), here1), false);
  assert.equal(shouldIntercept(click(), link('/music#x', {}), here1), true);
});

test('missing anchor or href is not intercepted', () => {
  assert.equal(shouldIntercept(click(), null, here0), false);
  assert.equal(shouldIntercept(click(), { getAttribute: () => null }, here0), false);
});
