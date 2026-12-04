// connect(): a page connects quietly and announces itself only when asked, keeps place keys
// inside what the realm accepts, and reads presence and counts for its own site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from './schema.js';

globalThis.location = { origin: 'https://blog.test', pathname: '/blog/%C3%BCber-mich/', search: '', hash: '', href: 'https://blog.test/blog/%C3%BCber-mich/' };
globalThis.document = { title: 'Über mich\n| Robin', visibilityState: 'visible' };

const posted = [];
const now = Date.now();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.pathname === '/sessions') {
    return Response.json({ token: 't', nick: 'Velvet Finch', expiresAt: new Date(now + 900_000).toISOString() }, { status: 201 });
  }
  if (u.pathname === '/events') {
    posted.push(JSON.parse(init.body));
    return Response.json({ id: 'x' }, { status: 202 });
  }
  if (u.pathname === '/api/presence') {
    const v = (site, key, ago) => ({
      visitor: `http://realm.test/visitors/${site}-${key}`, site,
      place: { id: `http://realm.test/sites/${site}/places/${encodeURIComponent(key)}`, site, key, name: key },
      since: new Date(now - ago).toISOString(), lastSeen: new Date(now - ago).toISOString(),
    });
    return Response.json({ realm: 'magic', actor: 'http://realm.test/actor', generatedAt: new Date(now).toISOString(),
      connected: { robin: 5, 'lantern-hill': 2 },
      visitors: [v('robin', '/', 1000), v('robin', '/blog/', 60_000), v('robin', '/old/', 3_600_000), v('lantern-hill', '/garden', 1000)] });
  }
  return new Response('not found', { status: 404 });
};

const { connect, connection, placeKey } = await import('../src/connect.js');

test('placeKey keeps only characters the realm accepts', () => {
  assert.equal(placeKey('/blog/%C3%BCber-mich/'), '/blog/-ber-mich/');
  assert.equal(placeKey('/a b?c'), '/a-b-c');
  assert.equal(placeKey(''), '/');
  assert.equal(placeKey('/' + 'x'.repeat(300)).length, 200);
});

test('connect() announces nothing by itself; arrive() announces the page as a valid ClientEvent', async () => {
  const realm = await connect({ realm: 'http://realm.test/', site: 'robin', heartbeat: 0 });
  assert.equal(await connection(), realm);
  assert.equal(await connect({ realm: 'http://elsewhere.test', site: 'x' }), realm, 'later calls return the first connection');
  assert.equal(realm.realm, 'http://realm.test');
  await realm.ready;
  await new Promise(r => setTimeout(r, 10));
  assert.equal(posted.length, 0, 'quiet by default');
  await realm.arrive();
  assert.equal(posted.length, 1);
  assert.deepEqual(posted[0], { type: 'arrive', place: '/blog/-ber-mich/', name: 'Über mich | Robin' });
  assert.equal(check('ClientEvent', posted[0]), null);
  assert.equal(realm.nick, 'Velvet Finch');

  await realm.interact({ id: 'telescope', name: 'Coin telescope', verb: 'use' });
  await realm.interact({ id: 'lamp', name: 'Lamp', verb: 'toggle' }, { on: true });
  assert.deepEqual(posted.slice(1), [
    { type: 'interact', object: 'telescope', action: 'use', name: 'Coin telescope' },
    { type: 'interact', object: 'lamp', action: 'toggle', name: 'Lamp', result: { on: true } },
  ]);
  for (const e of posted) assert.equal(check('ClientEvent', e), null);
});

test('presence() is this site, recently active', async () => {
  const realm = await connection();
  const here = await realm.presence();
  assert.deepEqual(here.map(v => v.place.key), ['/', '/blog/']);
  assert.equal((await realm.presence({ site: undefined })).length, 3, 'whole realm, still only the active ones');
  assert.equal((await realm.presence({ activeWithin: 10_000 })).length, 1);
});

test('connected() counts quiet visitors too', async () => {
  const realm = await connection();
  assert.equal(await realm.connected(), 5, 'this site');
  assert.equal(await realm.connected({ site: 'lantern-hill' }), 2);
  assert.equal(await realm.connected({ site: null }), 7, 'the whole realm');
});
