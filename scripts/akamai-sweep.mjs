#!/usr/bin/env node
/**
 * akamai-sweep2.mjs — hardened primitive sweep for Akamai Bot Manager.
 * Wraps every hook in try/catch; no Proxy on constructors (they can break
 * pages); polls __sw via a setInterval fallback in case addInitScript
 * eval order matters.
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const target = process.argv[2];
const tag = process.argv[3] || 'akamai';
const sink = { reqs: [], resp: [] };

const INIT = `(() => {
  try {
    if (window.__sw) return;
    window.__sw = { json: [], btoa: [], atob: [], unesc: [], enc: [], u8: [], te: [], cookie: [], storage: [], xhr: [], fetch: [], beacon: [], booted: Date.now() };
    const push = (k, v) => { try { window.__sw[k].push(v); } catch (e) {} };
    try {
      const RS = JSON.stringify;
      JSON.stringify = function (v, r, sp) {
        try {
          if (v && typeof v === 'object') {
            const keys = Object.keys(v);
            if (keys.length > 5) push('json', { ts: Date.now(), keys: keys.slice(0, 60), full: RS(v, r, sp).slice(0, 200000) });
          }
        } catch (e) {}
        return RS.call(this, v, r, sp);
      };
    } catch (e) {}
    try {
      const RB = window.btoa;
      window.btoa = function (s) { try { if (s && s.length > 40) push('btoa', { ts: Date.now(), s: s.slice(0, 200000) }); } catch (e) {} return RB.call(this, s); };
    } catch (e) {}
    try {
      const RA = window.atob;
      window.atob = function (s) { try { if (s && s.length > 40) push('atob', { ts: Date.now(), s: s.slice(0, 200000) }); } catch (e) {} return RA.call(this, s); };
    } catch (e) {}
    try {
      const RU = window.unescape;
      if (RU) window.unescape = function (s) { try { push('unesc', { ts: Date.now(), s: String(s).slice(0, 200000) }); } catch (e) {} return RU.call(this, s); };
    } catch (e) {}
    try {
      const RENC = window.encodeURIComponent;
      window.encodeURIComponent = function (s) { try { if (String(s).length > 200) push('enc', { ts: Date.now(), s: String(s).slice(0, 200000) }); } catch (e) {} return RENC.call(this, s); };
    } catch (e) {}
    try {
      const origOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (m, u) { this._url = u; return origOpen.call(this, m, u); };
    } catch (e) {}
    try {
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (body) {
        try {
          if (this._url) {
            push('xhr', { ts: Date.now(), url: this._url, body: typeof body === 'string' ? body.slice(0, 200000) : (body && typeof body.entries === 'function' ? 'formdata' : String(body)) });
          }
        } catch (e) {}
        return origSend.call(this, body);
      };
    } catch (e) {}
    try {
      const RF = window.fetch;
      window.fetch = function (input, init) {
        try {
          const u = typeof input === 'string' ? input : input && input.url;
          if (u) push('fetch', { ts: Date.now(), url: u, m: init && init.method, body: (init && typeof init.body === 'string') ? init.body.slice(0, 200000) : null });
        } catch (e) {}
        return RF.call(this, input, init);
      };
    } catch (e) {}
    try {
      const SB = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);
      if (SB) navigator.sendBeacon = function (u, data) {
        try { push('beacon', { ts: Date.now(), url: u, data: typeof data === 'string' ? data.slice(0, 100000) : (data instanceof Blob ? 'Blob(' + data.size + ')' : String(data)) }); } catch (e) {}
        return SB(u, data);
      };
    } catch (e) {}
    try {
      const dc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
      const set = dc.set;
      dc.set = function (v) { try { push('cookie', { ts: Date.now(), set: String(v).slice(0, 3000) }); } catch (e) {} return set.call(this, v); };
      Object.defineProperty(Document.prototype, 'cookie', dc);
    } catch (e) {}
    try {
      const ls = window.localStorage;
      if (ls && ls.setItem) ls.setItem = function (name, value) { try { push('storage', { ts: Date.now(), name, value: String(value).slice(0, 3000) }); } catch (e) {} return Object.getPrototypeOf(ls).setItem.call(ls, name, value); };
    } catch (e) {}
  } catch (e) {
    window.__sw = window.__sw || { bootErr: String(e) };
  }
})();`;

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'en-US', viewport: { width: 1440, height: 900 },
});
await ctx.addInitScript({ content: INIT });
const page = await ctx.newPage();
page.on('request', r => { sink.reqs.push({ u: r.url(), m: r.method() }); });
page.on('response', async r => {
  const u = r.url();
  if (/usbank/.test(u) && !/\.css|\.woff|\.png|\.jpg|\.svg|font|\.ico/.test(u)) {
    let b = ''; try { b = await r.text(); } catch (e) {}
    sink.resp.push({ s: r.status(), u: u.slice(0, 200), body: b.slice(0, 2000) });
  }
});
try { await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60000 }); } catch (e) { console.log('goto:', e.message.slice(0, 150)); }
await page.waitForTimeout(16000);
let cap = null;
try { cap = await page.evaluate(() => window.__sw).catch(() => null); } catch (e) {}
if (!cap || !cap.booted) {
  // try reading per-frame
  for (const fr of page.frames()) {
    try { const c = await fr.evaluate(() => window.__sw).catch(() => null); if (c && c.booted) { cap = c; break; } } catch (e) {}
  }
}
mkdirSync('/tmp/opencode/akamai', { recursive: true });
const out = `/tmp/opencode/akamai/${tag}-sweep2-${Date.now()}.json`;
writeFileSync(out, JSON.stringify({ target, sink, cap }, null, 2));
const c = cap || {};
console.log('cap booted:', !!c.booted, '| json', (c.json||[]).length, '| btoa', (c.btoa||[]).length, '| atob', (c.atob||[]).length, '| unesc', (c.unesc||[]).length, '| enc', (c.enc||[]).length, '| xhr', (c.xhr||[]).length, '| fetch', (c.fetch||[]).length, '| beacon', (c.beacon||[]).length, '| cookie', (c.cookie||[]).length, '| storage', (c.storage||[]).length);
console.log('--- akamai-ish cookies set ---');
for (const ck of (c.cookie || [])) if (/_abck|bm_sz|ak_bmsc/i.test(ck.set)) console.log('  ', ck.set.slice(0, 140));
console.log('--- xhr to randomized sensor paths ---');
for (const x of (c.xhr || [])) if (/coY8i6NUUjXCZAaKPCMgvNqA-Rs/.test(x.url) || /_sec|challenge|sensor/i.test(x.url)) console.log('  ', x.url.slice(0, 150), '| body:', String(x.body).slice(0, 300));
console.log('--- long fetch bodies ---');
for (const f of (c.fetch || [])) if (f.body && f.body.length > 100) console.log('  ', f.url.slice(0, 150), '| body:', f.body.slice(0, 300));
console.log('--- btoa big catches (sensor payloads) ---');
for (const b of (c.btoa || []).slice(0, 10)) console.log('  btoa', b.s.length, '->', JSON.stringify(b.s.slice(0, 120)));
console.log('--- interesting JSON.stringify ---');
for (const j of (c.json || []).slice(0, 10)) console.log('  keys:', (j.keys || []).join(', ').slice(0, 200));
console.log('wrote', out);
await browser.close();
