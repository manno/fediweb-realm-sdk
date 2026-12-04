// Room: members from the realm's live room, opaque throttled state, messages, reconnect with a fresh token, shards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../src/room.js';

class FakeES {
  static all = [];
  constructor(url) { this.url = url; this.handlers = {}; this.closed = false; FakeES.all.push(this); }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  emit(type, data) { this.handlers[type]({ data: JSON.stringify(data) }); }
  close() { this.closed = true; }
}
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

function fakeIO() {
  const io = {
    realm: 'http://realm.test', posts: [], tokens: [], profileFns: [], status: 204,
    async token(force) { io.tokens.push(force); return `tok${io.tokens.length}`; },
    async post(path, body, token) { io.posts.push({ path, body, token }); return { status: io.status }; },
    onProfile(fn) { io.profileFns.push(fn); return () => {}; },
  };
  return io;
}

test('members join, change state, update and leave', async () => {
  FakeES.all = [];
  const io = fakeIO();
  const room = new Room(io, { EventSource: FakeES });
  await tick();
  const es = FakeES.all[0];
  assert.equal(es.url, 'http://realm.test/room?token=tok1');
  const seen = [];
  for (const t of ['join', 'state', 'update', 'leave']) room.on(t, m => seen.push([t, m.id, m.name, m.state?.x, m.avatar]));
  es.emit('hello', { you: { id: 'me', name: 'Velvet Finch', anonymous: true }, members: [{ id: 'a', name: 'Amber Owl', anonymous: true, state: { x: 1 } }] });
  assert.equal(room.status, 'open');
  assert.equal(room.me.id, 'me');
  es.emit('join', { id: 'b', name: 'Bea', anonymous: false, avatar: 'https://s.test/b.png' });
  es.emit('state', { id: 'b', state: { x: 5, page: '/core' } });
  es.emit('update', { id: 'b', name: 'Quiet Fox', anonymous: true });
  es.emit('leave', { id: 'a' });
  assert.deepEqual(seen, [['join', 'a', 'Amber Owl', 1, undefined], ['join', 'b', 'Bea', undefined, 'https://s.test/b.png'],
    ['state', 'b', 'Bea', 5, 'https://s.test/b.png'], ['update', 'b', 'Quiet Fox', 5, undefined], ['leave', 'a', 'Amber Owl', 1, undefined]]);
  assert.deepEqual([...room.members.keys()], ['b']);
  room.close();
  assert.equal(es.closed, true);
  assert.equal(room.members.size, 0);
  assert.equal(room.status, 'closed');
});

test('a named room is asked for by name', async () => {
  FakeES.all = [];
  const room = new Room(fakeIO(), { EventSource: FakeES, name: '/blog/hello/' });
  await tick();
  assert.equal(FakeES.all[0].url, 'http://realm.test/room?token=tok1&name=%2Fblog%2Fhello%2F');
  room.close();
});

test('state is sent about ten times a second, only when it changes; patch merges', async () => {
  FakeES.all = [];
  const io = fakeIO();
  const room = new Room(io, { EventSource: FakeES });
  room.setState({ x: 1 }); // before hello: kept until connected
  await tick();
  FakeES.all[0].emit('hello', { you: { id: 'me', name: 'x' }, members: [] });
  await tick(5);
  assert.deepEqual(io.posts.map(p => [p.path, p.body]), [['/room/state', { member: 'me', state: { x: 1 } }]]);
  for (let i = 2; i < 30; i++) room.setState({ x: i, page: '/core' });
  await tick(150);
  assert.equal(io.posts.length, 2);
  assert.deepEqual(io.posts[1].body, { member: 'me', state: { x: 29, page: '/core' } });
  room.setState({ x: 3 }); // changed and changed back before the next send: nothing goes out
  room.setState({ x: 29, page: '/core' });
  await tick(150);
  assert.equal(io.posts.length, 2, 'unchanged state is not sent again');
  room.patch({ voice: true, page: null });
  assert.deepEqual(room.state, { x: 29, voice: true });
  assert.throws(() => room.setState([1]), TypeError);
  assert.throws(() => room.setState({ s: 'x'.repeat(1100) }), RangeError);
  await tick(150);
  assert.deepEqual(io.posts.at(-1).body.state, { x: 29, voice: true });
  room.close();
});

test('messages: send to one or all, receive with from', async () => {
  FakeES.all = [];
  const io = fakeIO();
  const room = new Room(io, { EventSource: FakeES });
  const got = [];
  room.on('message', m => got.push(m));
  await assert.rejects(room.send('early'), /not in the room/);
  await tick();
  const es = FakeES.all[0];
  es.emit('hello', { you: { id: 'me', name: 'x' }, members: [{ id: 'a', name: 'A' }] });
  await room.send({ text: 'hi all' });
  await room.send({ sdp: 'v=0' }, 'a');
  assert.deepEqual(io.posts.map(p => [p.path, p.body]), [
    ['/room/send', { member: 'me', data: { text: 'hi all' } }],
    ['/room/send', { member: 'me', data: { sdp: 'v=0' }, to: 'a' }],
  ]);
  es.emit('message', { from: 'a', data: { sdp: 'v=0' }, direct: true });
  assert.deepEqual(got, [{ from: 'a', data: { sdp: 'v=0' }, direct: true }]);
  io.status = 409;
  await assert.rejects(room.send('x', 'gone'), /409/);
  room.close();
});

test('a broken stream reconnects with a fresh token; a sign-in rejoins at once', async () => {
  FakeES.all = [];
  const io = fakeIO();
  const room = new Room(io, { EventSource: FakeES });
  const left = [];
  room.on('leave', m => left.push(m.id));
  await tick();
  FakeES.all[0].emit('hello', { you: { id: 'me', name: 'x' }, members: [{ id: 'a', name: 'A' }] });
  FakeES.all[0].onerror();
  assert.equal(room.status, 'connecting');
  assert.deepEqual(left, ['a']); // nobody is shown while disconnected
  await tick(1100);
  assert.equal(FakeES.all.length, 2);
  assert.deepEqual(io.tokens, [false, true]); // forced: the old token may be what failed
  FakeES.all[1].emit('hello', { you: { id: 'me2', name: 'x' }, members: [] });
  io.profileFns[0]({ name: 'Bea' });
  await tick(5);
  assert.equal(FakeES.all.length, 3);
  assert.equal(FakeES.all[1].closed, true);
  room.close();
});

test('a 404 on state (the realm forgot us) rejoins at once after a while', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  FakeES.all = [];
  const io = fakeIO();
  io.status = 404;
  const room = new Room(io, { EventSource: FakeES });
  await tick();
  FakeES.all[0].emit('hello', { you: { id: 'me', name: 'x' }, members: [] });
  t.mock.timers.tick(60_000); // the member was up for a minute
  room.setState({ x: 1 });
  await tick(20);
  assert.equal(FakeES.all.length, 2);
  room.close();
});

test('a 404 right after every join backs off instead of rejoining in a loop', async () => {
  FakeES.all = [];
  const io = fakeIO();
  io.status = 404; // e.g. a realm that doesn't take what this client sends
  const room = new Room(io, { EventSource: FakeES });
  await tick();
  FakeES.all[0].emit('hello', { you: { id: 'me', name: 'x' }, members: [] });
  room.setState({ x: 1 });
  await tick(50);
  assert.equal(FakeES.all.length, 1, 'no immediate rejoin');
  await tick(1000);
  assert.equal(FakeES.all.length, 2, 'rejoined after 1 s');
  FakeES.all[1].emit('hello', { you: { id: 'me2', name: 'x' }, members: [] });
  room.setState({ x: 2 });
  await tick(1100);
  assert.equal(FakeES.all.length, 2, 'the second try waits longer (2 s), the hello did not reset it');
  await tick(1000);
  assert.equal(FakeES.all.length, 3);
  room.close();
});

test('shards: a reshard hello keeps who came along, others leave and join', async () => {
  FakeES.all = [];
  const io = fakeIO();
  const room = new Room(io, { EventSource: FakeES });
  const seen = [];
  for (const t of ['join', 'leave']) room.on(t, m => seen.push(`${t} ${m.id}${room.resharding ? '*' : ''}`));
  room.on('reshard', s => seen.push(`reshard ${s.n}`));
  await tick();
  const es = FakeES.all[0];
  es.emit('hello', { you: { id: 'me', name: 'x' }, members: [{ id: 'a' }, { id: 'b' }],
    shard: { id: 's2', n: 2, size: 3 }, shards: 2, shardSize: 9 });
  assert.equal(room.shards, 2);
  seen.length = 0;
  es.emit('hello', { reshard: true, you: { id: 'me', name: 'x' }, members: [{ id: 'a' }, { id: 'c' }],
    shard: { id: 's1', n: 1, size: 4 }, shards: 1 });
  assert.deepEqual(seen, ['leave b*', 'join c*', 'reshard 1']);
  assert.equal(room.shards, 1);
  await room.findMorePeople(['a']).catch(() => {});
  assert.deepEqual(io.posts.at(-1).body, { member: 'me', with: ['a'] });
  io.post = async () => ({ status: 409, ok: false, json: async () => ({ error: "you're already where the most people are" }) });
  await assert.rejects(room.findMorePeople(), /most people/);
  room.close();
});
