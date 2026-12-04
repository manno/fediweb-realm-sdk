// Browser test: examples/static-site with a real realm and a fake Mastodon this script runs.
//   REALM_SIGNIN_INSECURE=1 REALM_CONFIG=fediweb-realm-sdk/examples/realm.config.json realmd   (:8083)
//   python3 -m http.server 8123   (in the folder that holds fediweb-realm-sdk)
//   node fediweb-realm-sdk/test/browser/static-site.mjs
// Checks: one script tag connects, the visit is announced, the badge counts two readers, the
// bell is a public Interact, sign-in through the fake server, a guestbook entry.
import { createRequire } from 'node:module';
import http from 'node:http';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8123';
const REALM = process.env.REALM || 'http://localhost:8083';
const SHOTS = process.env.SHOTS;
const page = `${BASE}/fediweb-realm-sdk/examples/static-site/`;

// ---- fake Mastodon (says yes to everything; the realm still checks PKCE) --------------
const codes = new Map();
const fake = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (v, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const form = new URLSearchParams(body);
    const me = `http://${host}`;
    if (u.pathname === '/.well-known/webfinger') {
      return json({ subject: `acct:robin@${host}`, links: [{ rel: 'self', type: 'application/activity+json', href: `${me}/users/robin` }] });
    }
    if (u.pathname === '/.well-known/oauth-authorization-server') return json({ scopes_supported: ['profile', 'read'] });
    if (u.pathname === '/api/v1/apps') return json({ client_id: 'c1', client_secret: 's1' });
    if (u.pathname === '/oauth/authorize') {
      const code = `code-${codes.size + 1}`;
      codes.set(code, u.searchParams.get('code_challenge'));
      const back = new URL(u.searchParams.get('redirect_uri'));
      back.search = new URLSearchParams({ code, state: u.searchParams.get('state') });
      res.writeHead(302, { location: back.href });
      return res.end();
    }
    if (u.pathname === '/oauth/token') {
      const ok = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === codes.get(form.get('code'));
      return ok ? json({ access_token: 'tok', token_type: 'Bearer' }) : json({ error: 'invalid_grant' }, 400);
    }
    if (u.pathname === '/api/v1/accounts/verify_credentials') {
      return json({ username: 'robin', acct: 'robin', display_name: 'Robin Fields', uri: `${me}/users/robin`, url: `${me}/@robin`, avatar_static: '' });
    }
    if (u.pathname === '/oauth/revoke') return json({});
    json({}, 404);
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const host = `127.0.0.1:${fake.address().port}`;

// ---- two readers -----------------------------------------------------------------------
const b = await chromium.launch();
const errs = [];
const open = async () => {
  const p = await (await b.newContext({ viewport: { width: 900, height: 900 } })).newPage();
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await p.goto(page);
  return p;
};
const shot = (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

try {
  const a = await open();
  await a.waitForSelector('realm-signin .fw-si-who b');
  const nick = await a.textContent('realm-signin .fw-si-who b');
  assert.match(nick, /^[A-Z][a-z]+ [A-Z][a-z]+$/, `pseudonym: ${nick}`);
  // Readers of an earlier run may still count (presence keeps 5 minutes), so count from here.
  await a.waitForFunction(() => +document.querySelector('realm-here')?.dataset.count >= 1, null, { timeout: 8000 });
  const before = +(await a.getAttribute('realm-here', 'data-count'));

  const second = await open();
  await second.waitForSelector('realm-signin .fw-si-who b');
  // The badge looks again when someone arrives.
  await a.waitForFunction(n => +document.querySelector('realm-here')?.dataset.count === n, before + 1, { timeout: 8000 });
  assert.equal(await a.textContent('realm-here .fw-here-text'), `${before + 1} readers here`);
  assert.equal(await a.locator('.meadow .walker').count(), Math.min(8, before + 1));

  // What reached the realm: the arrivals and the bell, with the page as the place, no more.
  await a.click('[data-ring]');
  await a.waitForSelector('.bell-note:not([hidden])');
  await a.waitForTimeout(300);
  const items = (await (await fetch(`${REALM}/outbox?page=1`)).json()).orderedItems;
  const kinds = items.map(i => `${i.type} ${i.object?.name ?? i.location?.name ?? ''}`.trim());
  assert.ok(kinds.filter(k => k === 'Arrive Example blog').length >= 2, kinds.join(', '));
  assert.ok(kinds.includes('Interact Bell'), kinds.join(', '));
  assert.ok(items.every(i => i.location?.id?.endsWith('/places/%2Ffediweb-realm-sdk%2Fexamples%2Fstatic-site%2F') ?? true), 'the place is the page path');
  await a.waitForFunction(() => document.querySelector('recently-here')?.shadowRoot?.querySelectorAll('li:not(.empty)').length >= 2);
  await shot(a, 'static-anonymous');

  // The guestbook asks to sign in before writing.
  await a.waitForSelector('realm-guestbook input[name=handle]');
  assert.equal(await a.$('realm-guestbook textarea'), null);

  // Sign in from the header chip: off to the fake server and back, signed in.
  await a.click('realm-signin .fw-si-open');
  await a.fill('realm-signin input[name=handle]', `robin@${host}`);
  await a.click('realm-signin form button[type=submit]');
  await a.waitForURL(u => u.href.startsWith(page) && !u.hash.includes('signin'), { timeout: 10000 });
  await a.waitForFunction(() => document.querySelector('realm-signin .fw-si-name')?.textContent === 'Robin Fields', null, { timeout: 8000 });
  await a.waitForFunction(() => /Writing as Robin Fields/.test(document.querySelector('realm-guestbook')?.textContent));
  await a.fill('realm-guestbook textarea', 'Hello from the example page!');
  await a.click('realm-guestbook form button[type=submit]');
  await a.waitForFunction(() => /Hello from the example page!/.test(document.querySelector('realm-guestbook .fw-gb-list')?.textContent));
  await shot(a, 'static-signed-in');

  // The other reader sees the entry (after a reload), and still can't write.
  await second.reload();
  await second.waitForFunction(() => /Hello from the example page!/.test(document.querySelector('realm-guestbook .fw-gb-list')?.textContent ?? ''));
  assert.equal(await second.$('realm-guestbook textarea'), null);

  // Signing out goes back to the pseudonym.
  await a.click('realm-signin .fw-si-link');
  await a.waitForSelector('realm-signin .fw-si-who b');

  assert.deepEqual(errs, []);
  console.log(`static site ok: ${nick} → Robin Fields, ${before} + 1 readers, bell rang, guestbook signed`);
} finally {
  await b.close();
  fake.close();
}
