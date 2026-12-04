// Group: list/add/update/remove over the realm's group API, live watch with reconnect.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group } from '../src/group.js';

class FakeES {
  static all = [];
  constructor(url) { this.url = url; this.handlers = {}; this.readyState = 0; FakeES.all.push(this); }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  emit(type, data) { this.handlers[type]({ data: JSON.stringify(data) }); }
  close() { this.readyState = 2; }
}
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

function fakeRealm(responses) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, auth: init.headers.authorization, body: init.body && JSON.parse(init.body) });
    const [status, body] = responses.shift() ?? [200, {}];
    return { status, ok: status < 300, json: async () => body };
  };
  const tokens = [];
  return { calls, tokens, io: { realm: 'http://realm.test', async token(force) { tokens.push(force); return `tok${tokens.length}`; } } };
}

test('list, add a note, update data by key, remove', async () => {
  const { calls, io } = fakeRealm([
    [200, { items: [{ id: 'i1', type: 'Note' }] }],
    [201, { id: 'i2', type: 'Note' }],
    [200, { id: 'i3', type: 'Data' }],
    [403, { error: 'only the author or a moderator can remove an item' }],
  ]);
  const g = new Group(io, 'hill guestbook');
  assert.deepEqual(await g.list({ context: '', limit: 5 }), [{ id: 'i1', type: 'Note' }]);
  assert.equal(calls[0].url, 'http://realm.test/groups/hill%20guestbook/items?limit=5&context=');
  assert.equal(calls[0].auth, 'Bearer tok1');
  await g.add({ content: 'hi', context: 'inn' });
  assert.deepEqual(calls[1].body, { type: 'Note', content: 'hi', context: 'inn' });
  await g.update('best', { ms: 800 }, { context: 'race' });
  assert.deepEqual(calls[2].body, { type: 'Data', data: { ms: 800 }, context: 'race', key: 'best' });
  await assert.rejects(g.remove('i1'), /only the author/);
  assert.equal(calls[3].method, 'DELETE');
  assert.equal(calls[3].url, 'http://realm.test/groups/hill%20guestbook/items/i1');
});

test('an expired token is renewed once', async () => {
  const { calls, tokens, io } = fakeRealm([[401, {}], [200, { items: [] }]]);
  await new Group(io, 'g').list();
  assert.deepEqual(tokens, [false, true]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'http://realm.test/groups/g/items?limit=30');
});

test('watch: items and removes live, a refused stream reopens with a fresh token', async () => {
  FakeES.all = [];
  const { io, tokens } = fakeRealm([]);
  const seen = [];
  const stop = new Group(io, 'g', { EventSource: FakeES }).watch(ev => seen.push(ev), { context: 'main' });
  await tick();
  const es = FakeES.all[0];
  assert.equal(es.url, 'http://realm.test/groups/g/stream?context=main&token=tok1');
  es.emit('open', {});
  es.emit('item', { id: 'i1', type: 'Note', content: 'hi' });
  es.emit('remove', { id: 'i0', context: 'main' });
  es.readyState = 2;
  es.handlers.error();
  await tick(1100);
  const es2 = FakeES.all[1];
  assert.ok(es2, 'reopened');
  assert.deepEqual(tokens, [false, true]);
  es2.emit('open', {});
  assert.deepEqual(seen, [{ type: 'item', item: { id: 'i1', type: 'Note', content: 'hi' } }, { type: 'remove', id: 'i0', context: 'main' }, { type: 'reconnect' }]);
  stop();
  assert.equal(es2.readyState, 2);
});

test('group items and writes match the schema', async () => {
  const { check } = await import('./schema.js');
  const validate = (def, v) => { const err = check(def, v); if (err) throw new Error(err); };
  const item = { id: 'i1', uri: 'http://realm.test/groups/g/items/i1', group: 'g', type: 'Data', context: 'race', data: { ms: 800 }, key: 'best',
    site: 'hill', author: { actor: 'https://s.test/users/a', name: 'A', handle: 'a@s.test' }, published: '2026-12-04T12:00:00Z' };
  validate('GroupItemsResponse', { group: 'g', context: 'race', total: 1, items: [item] });
  validate('GroupWrite', { type: 'Data', data: { ms: 800 }, context: 'race', key: 'best' });
  validate('GroupWrite', { content: 'hi', context: 'main' });
  assert.throws(() => validate('GroupWrite', { type: 'Data', data: null }));
  assert.throws(() => validate('GroupItem', { ...item, context: 'no spaces' }));
});
