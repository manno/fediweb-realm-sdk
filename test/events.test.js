// The realm SDK's emitted activities and realm events must match events.schema.json, the contract
// the realm server (Go) and the realm viewer test against too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildActivity, RealmTransport, realmItem } from '../src/realm.js';
import { check, schema } from './schema.js';

const valid = (def, value) => assert.equal(check(def, value), null, `${def}: ${JSON.stringify(value)}`);
const invalid = (def, value) => assert.notEqual(check(def, value), null, `${def} should reject ${JSON.stringify(value)}`);

const site = { id: 'lantern-hill', name: 'Lantern Hill' };
const visitor = { id: 'anon:1234', anonymous: true, profile: null };

// Places and objects as a site would describe them; the zone carries a rect, which must not leak.
function worlds() {
  return [{
    zones: [{ id: 'library', name: 'Library', place: '/library', rect: [0, 0, 4, 4] }, { id: 'garden', name: 'Garden', rect: [4, 0, 4, 4], url: '/garden.html' }],
    objects: [{ id: 'reading-lamp', name: 'Reading lamp', verb: 'toggle', kind: 'toggle', at: [1, 1], tile: 1, visibility: 'public' }],
  }, {
    zones: [{ id: '/blog/hello/', name: 'Hello, world' }],
    objects: [{ id: 'bell', name: 'Shop bell', verb: 'ring' }],
  }];
}

function activities() {
  const out = [];
  for (const w of worlds()) {
    for (const zone of w.zones ?? []) {
      out.push(buildActivity({ type: 'Arrive', site, visitor, place: zone }));
      out.push(buildActivity({ type: 'Leave', site, visitor, place: zone }));
    }
    for (const object of w.objects ?? []) {
      out.push(buildActivity({ type: 'Interact', site, visitor, object, result: { on: true } }));
    }
  }
  return out;
}

test('buildActivity output is a valid SdkActivity', () => {
  const acts = activities();
  assert.ok(acts.length > 3);
  for (const a of acts) valid('SdkActivity', a);
});

test('RealmTransport.send posts valid ClientEvents', async () => {
  const posted = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    if (path === '/sessions') {
      return Response.json({ token: 't', expiresAt: new Date(Date.now() + 900_000).toISOString() }, { status: 201 });
    }
    if (path === '/events') {
      posted.push(JSON.parse(init.body));
      return Response.json({ id: 'x' }, { status: 202 });
    }
    return new Response('not found', { status: 404 });
  };
  try {
    const t = new RealmTransport({ realm: 'http://realm.test', siteId: site.id, handoff: null });
    for (const a of activities()) await t.send(a);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(posted.some(e => e.type === 'arrive') && posted.some(e => e.type === 'interact'), 'sent both kinds');
  assert.ok(posted.some(e => e.result?.on === true), 'a toggle carries its new state');
  for (const e of posted) valid('ClientEvent', e);
});

test('schema rejects what the realm rejects', () => {
  invalid('ClientEvent', { type: 'arrive', place: '/library', x: 3, y: 4 });
  invalid('ClientEvent', { type: 'leave', place: '/library' });
  invalid('ClientEvent', { type: 'interact', object: 'lamp', action: 'Sign the book' });
});

test('toRealmEvent sends a toggle state but not a count', () => {
  const object = { id: 'beacon', name: 'Beacon', verb: 'toggle' };
  const on = RealmTransport.toRealmEvent(buildActivity({ type: 'Interact', site, visitor, object, result: { on: false } }));
  assert.deepEqual(on.result, { on: false });
  valid('ClientEvent', on);
  const count = RealmTransport.toRealmEvent(buildActivity({ type: 'Interact', site, visitor, object: { ...object, verb: 'sign' }, result: { count: 4 } }));
  assert.equal(count.result, undefined);
});

test('realmItem reads site, object and state from a realm activity', () => {
  const a = {
    id: 'http://realm.test/activities/1', type: 'Interact', actor: 'http://realm.test/visitors/anon-1',
    published: '2026-12-01T12:00:00Z', to: ['https://www.w3.org/ns/activitystreams#Public'], action: 'toggle',
    object: { id: 'http://realm.test/sites/driftwood-pier/objects/beacon', type: 'Object', name: 'Beacon' },
    location: { id: 'http://realm.test/sites/driftwood-pier/places/%2Fpier', type: 'Place' }, result: { on: true },
  };
  valid('RealmActivity', a);
  const it = realmItem(a);
  assert.deepEqual({ ...it, activity: undefined }, {
    type: 'Interact', site: 'driftwood-pier', object: 'beacon', place: '/pier', action: 'toggle', on: true,
    published: a.published, visitor: a.actor, activity: undefined,
  });
  assert.equal(realmItem({ type: 'Arrive', location: { id: 'http://elsewhere.test/x' } }), null);
});
