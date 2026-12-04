/**
 * A group of the realm: persistent shared data that sites of the realm read and write
 * together, e.g. a guestbook, a leaderboard, a lamp's last state, a vote.
 *
 *   const g = realm.group('my-site-guestbook');          // the id is in the realm's config
 *   const items = await g.list({ context: 'main' });     // newest change first
 *   await g.add({ content: 'Hello from Lantern Hill', context: 'main' });   // a Note
 *   await g.update('best', { ms: 812 }, { context: 'race' });              // Data by key
 *   const stop = g.watch(ev => ...,  { context: 'main' }); // {type: 'item', item} | {type: 'remove', id}
 *   await g.remove(item.id);                             // your own, or any if you moderate it
 *
 * Only visitors signed in with a fediverse account write (realm.signIn()); everyone reads a
 * public group, and pages of the group's sites read a "realm" group. Items are public with the
 * author's fediverse name and avatar. An item is {id, uri, group, type: 'Note' | 'Data',
 * context, content?, data?, key?, site, author: {actor, name, handle, avatar?, url?},
 * published, updated?}. context (a page, a book, a topic) and key are yours: the realm doesn't
 * look into them. Writing Data with a key you used before in that context replaces your item.
 *
 * Realm API: GET {realm}/groups/{id}/items?context=&limit=&author=, POST …/items
 * {type, content | data, context, key?}, DELETE …/items/{item}, GET …/stream?context= (SSE).
 */

const RETRY = [1000, 2000, 5000, 10_000, 30_000];

export class Group {
  /**
   * Made by RealmTransport.group(). io: {realm, token(force) -> Promise<string>}; EventSource
   * can be swapped for tests.
   */
  constructor(io, id, { EventSource: ES = globalThis.EventSource } = {}) {
    this.io = io;
    this.id = id;
    this.ES = ES;
    this.url = `${io.realm}/groups/${encodeURIComponent(id)}`;
  }

  async #call(method, path, body) {
    for (const force of [false, true]) {
      const res = await fetch(this.url + path, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${await this.io.token(force)}` },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 401) continue;
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `group ${this.id}: ${res.status}`);
      return out;
    }
    throw new Error(`group ${this.id}: session expired`);
  }

  /** Items, newest change first. context: one context (else all); author: actor URL or handle. */
  async list({ context, limit = 30, author } = {}) {
    return (await this.#call('GET', `/items?${query({ context, limit, author })}`)).items;
  }

  /** Write an item: {content, context} (a Note) or {type: 'Data', data, context, key?}. */
  add(item) {
    const { type = 'data' in item ? 'Data' : 'Note', content, data, context = '', key } = item;
    return this.#call('POST', '/items', { type, content, data, context, key });
  }

  /** Your Data item with this key (in this context): created, or replaced. */
  update(key, data, { context = '' } = {}) {
    return this.add({ type: 'Data', data, context, key });
  }

  remove(id) {
    return this.#call('DELETE', `/items/${encodeURIComponent(id)}`);
  }

  /**
   * Live changes: fn({type: 'item', item}) for a new or changed item, fn({type: 'remove', id,
   * context}). Reconnects by itself; after a reconnect fn({type: 'reconnect'}), so you can
   * list() again for what you missed. Returns stop().
   */
  watch(fn, { context } = {}) {
    if (!this.ES) return () => {};
    let es = null, stopped = false, tries = 0, timer = null;
    const open = async () => {
      let token = '';
      try { token = await this.io.token(tries > 0); } catch { /* public groups read without one */ }
      if (stopped) return;
      es = new this.ES(`${this.url}/stream?${query({ context, token })}`);
      es.addEventListener('open', () => { if (tries > 0) fn({ type: 'reconnect' }); tries = 0; });
      es.addEventListener('item', e => fn({ type: 'item', item: JSON.parse(e.data) }));
      es.addEventListener('remove', e => fn({ type: 'remove', ...JSON.parse(e.data) }));
      es.addEventListener('error', () => {
        // The browser retries by itself while the stream is merely interrupted; a refusal
        // (e.g. an expired token) closes it, so open a new one with a fresh token.
        if (stopped || es.readyState !== 2) return;
        es.close();
        timer = setTimeout(open, RETRY[Math.min(tries++, RETRY.length - 1)]);
      });
    };
    open();
    return () => { stopped = true; clearTimeout(timer); es?.close(); };
  }
}

function query(o) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  // An empty context is a context too (the group's default one), unlike a missing one.
  if (o.context === '') q.set('context', '');
  return q.toString();
}
