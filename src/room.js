/**
 * A live room of a site: who else is here right now, and what they share while they are.
 *
 *   const room = realm.room();                 // the site's room; realm.room('/blog/hello/') a named one
 *   room.on('join',  m => show(m));            // {id, name, anonymous, handle?, avatar?, url?, state?}
 *   room.on('state', m => redraw(m));          // m.state changed: whatever their page sent
 *   room.on('update', m => rename(m));         // they signed in or out
 *   room.on('leave', m => hide(m));
 *   room.patch({ reading: '/blog/hello/' });   // your state: a small JSON object, sent ~10/s at most
 *   room.send({ text: 'hi' });                 // a message to everyone else here, or room.send(data, id)
 *   room.on('message', ({ from, data, direct }) => ...);
 *
 * The realm doesn't look into state or messages and doesn't know what they mean: a game can
 * put an avatar's position in its state, a call its WebRTC offers in messages, a blog a
 * "reading" flag. The realm passes them only to the others in the same room (and shard) right
 * now, keeps only the latest state of each member in memory, and never stores, announces or
 * federates any of it. A page that doesn't call room() shares nothing here.
 *
 * Shards: a busy room is split into shards of a few visitors each (the realm's roomShardSize,
 * default 9); you see only yours. Thin shards merge after a grace period, or now with
 * room.findMorePeople(ids) (ids: members of your shard to take along). 'shards' {count, shard}
 * and 'reshard' (shard) tell you about it; members who aren't in the new shard 'leave', new
 * ones 'join'; room.resharding is true meanwhile.
 *
 * Realm API: GET {realm}/room?token=&name= (SSE: hello, join, state, update, leave, message,
 * shards), POST {realm}/room/state {member, state}, /room/send {member, to?, data},
 * /room/reshard {member, with?}.
 */

const SEND_EVERY = 100;      // ms between state updates (the realm drops anything under 45)
const MAX_STATE = 1024;      // bytes of JSON, as the realm allows
const RETRY = [1000, 2000, 5000, 10_000, 30_000];
// A member that lasted less than this was no real connection: the next try backs off further.
const STABLE = 10_000;

export class Room {
  /**
   * Made by RealmTransport.room(). io: {realm, token(force) -> Promise<string>, post(path, body, token)
   * -> Promise<Response>, onProfile(fn)}; EventSource can be swapped for tests.
   */
  constructor(io, { name = '', EventSource: ES = globalThis.EventSource } = {}) {
    this.io = io;
    this.ES = ES;
    /** The room's name ('' = the site's room). */
    this.name = name;
    /** Everyone else in the room (your shard of it), by member id. */
    this.members = new Map();
    /** This tab's own member ({id, name, ...}), once connected. */
    this.me = null;
    /** 'connecting' | 'open' | 'closed' */
    this.status = 'connecting';
    /** Your own state, as last given to setState()/patch(). */
    this.state = {};
    /** Your shard {id, n, size} (a room is split into shards of shardSize visitors). */
    this.shard = null;
    /** How many shards the room has right now. */
    this.shards = 1;
    this.shardSize = null;
    /** True while the leave/join events of a move to another shard are emitted. */
    this.resharding = false;
    this.#listeners = new Map();
    this.#offProfile = io.onProfile?.(() => this.#reconnect(0)) ?? null;
    this.#open();
  }
  #listeners;
  #offProfile;
  #es = null;
  #retry = 0;
  #joinedAt = 0;      // when the current member got its hello
  #timer = null;
  #sent = null;       // JSON of the state the realm has
  #sendTimer = null;
  #lastSend = 0;
  #closed = false;

  /**
   * on(type, fn): 'join' | 'state' | 'update' | 'leave' get the member; 'open' gets the member
   * list after (re)connecting; 'status' the new status; 'message' {from, data, direct};
   * 'shards' {count, shard}; 'reshard' the new shard. Returns an unsubscribe function.
   */
  on(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(fn);
    return () => this.#listeners.get(type)?.delete(fn);
  }
  #emit(type, arg) {
    for (const fn of this.#listeners.get(type) ?? []) { try { fn(arg); } catch (e) { console.error(e); } }
  }
  #setStatus(s) { if (this.status !== s) { this.status = s; this.#emit('status', s); } }

  /** Replace your state (a JSON object of at most 1 KB). Sent ~10 times a second at most. */
  setState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new TypeError('room state must be an object');
    const json = JSON.stringify(state);
    if (new TextEncoder().encode(json).length > MAX_STATE) throw new RangeError('room state is larger than 1 KB');
    this.state = JSON.parse(json);
    this.#schedule();
  }

  /** Change some keys of your state; a key set to null or undefined is removed. */
  patch(partial) {
    const next = { ...this.state };
    for (const [k, v] of Object.entries(partial ?? {})) {
      if (v === null || v === undefined) delete next[k]; else next[k] = v;
    }
    this.setState(next);
  }

  /** Send data (JSON, up to 16 KB) to one member of your shard (to = their id) or to everyone else. */
  async send(data, to) {
    const me = this.me;
    if (!me) throw new Error('not in the room');
    const body = { member: me.id, data, ...(to ? { to } : {}) };
    let res = await this.io.post('/room/send', body, await this.io.token(false));
    if (res.status === 401) res = await this.io.post('/room/send', body, await this.io.token(true));
    if (res.status >= 300) throw new Error(`send: ${res.status}`);
  }

  /**
   * "Find more people": move to a shard with more visitors now, taking along the members of
   * your shard you name (e.g. the people you're talking to), or with your whole shard if it
   * fits. Resolves {shard, moved}; rejects with the realm's reason (e.g. you are already where
   * most people are).
   */
  async findMorePeople(withIds = []) {
    const me = this.me;
    if (!me) throw new Error('not in the room');
    const body = { member: me.id, with: [...withIds] };
    let res = await this.io.post('/room/reshard', body, await this.io.token(false));
    if (res.status === 401) res = await this.io.post('/room/reshard', body, await this.io.token(true));
    const out = await res.json?.().catch(() => ({})) ?? {};
    if (res.status >= 300) throw new Error(out.error || `reshard: ${res.status}`);
    return out;
  }

  /** Leave the room for good. */
  close() {
    this.#closed = true;
    this.#offProfile?.();
    clearTimeout(this.#timer);
    clearTimeout(this.#sendTimer);
    this.#es?.close();
    this.#es = null;
    this.#clear();
    this.#setStatus('closed');
  }

  /** Moved to another shard: the same member, new company. Only those not there any more leave. */
  #reshard({ you, members }) {
    this.resharding = true; // pages can tell these leaves and joins from people coming and going
    const now = new Map(members.map(m => [m.id, m]));
    for (const [id, m] of [...this.members]) {
      if (!now.has(id)) { this.members.delete(id); this.#emit('leave', m); }
    }
    Object.assign(this.me, you);
    const joined = [];
    for (const m of members) {
      const old = this.members.get(m.id);
      if (old) Object.assign(old, m);
      else { this.members.set(m.id, m); joined.push(m); }
    }
    for (const m of joined) this.#emit('join', m);
    this.resharding = false;
    this.#emit('shards', { count: this.shards, shard: this.shard });
    this.#emit('reshard', this.shard);
  }

  #clear() {
    for (const m of this.members.values()) this.#emit('leave', m);
    this.members.clear();
    this.me = null;
  }

  async #open(force = false) {
    if (this.#closed) return;
    this.#setStatus('connecting');
    let token;
    try { token = await this.io.token(force); } catch { return this.#reconnect(); }
    if (this.#closed) return;
    const name = this.name ? `&name=${encodeURIComponent(this.name)}` : '';
    const es = new this.ES(`${this.io.realm}/room?token=${encodeURIComponent(token)}${name}`);
    this.#es = es;
    const data = ev => JSON.parse(ev.data);
    es.addEventListener('hello', ev => {
      const h = data(ev);
      const { you, members } = h;
      if (!h.reshard) this.#joinedAt = Date.now();
      this.shard = h.shard ?? null;
      this.shards = h.shards ?? 1;
      this.shardSize = h.shardSize ?? null;
      if (h.reshard && this.me?.id === you.id) return this.#reshard(h);
      this.#clear();
      this.me = you;
      for (const m of members) this.members.set(m.id, m);
      this.#setStatus('open');
      this.#emit('open', [...this.members.values()]);
      for (const m of members) this.#emit('join', m);
      this.#sent = null; // a new member: tell the room our state
      this.#schedule();
    });
    es.addEventListener('shards', ev => {
      const { count, shard } = data(ev);
      this.shards = count;
      this.shard = shard;
      this.#emit('shards', { count, shard });
    });
    es.addEventListener('join', ev => {
      const m = data(ev);
      this.members.set(m.id, m);
      this.#emit('join', m);
    });
    es.addEventListener('update', ev => {
      const u = data(ev);
      if (u.id === this.me?.id) { this.me = { ...this.me, ...u }; return; }
      const m = this.members.get(u.id);
      if (!m) return;
      for (const k of ['handle', 'avatar', 'url']) delete m[k];
      Object.assign(m, u);
      this.#emit('update', m);
    });
    es.addEventListener('state', ev => {
      const { id, state } = data(ev);
      const m = this.members.get(id);
      if (!m) return;
      m.state = state;
      this.#emit('state', m);
    });
    es.addEventListener('leave', ev => {
      const m = this.members.get(data(ev).id);
      if (!m) return;
      this.members.delete(m.id);
      this.#emit('leave', m);
    });
    es.addEventListener('message', ev => this.#emit('message', data(ev)));
    // Any error ends this member; the next connection is a new one (with a fresh token).
    es.onerror = () => { if (this.#es === es) this.#reconnect(); };
  }

  #reconnect(delay) {
    if (this.#closed) return;
    this.#es?.close();
    this.#es = null;
    this.#clear();
    this.#setStatus('connecting');
    clearTimeout(this.#timer);
    // Back off unless the last member was up for a while (then this is a fresh failure).
    if (this.#joinedAt && Date.now() - this.#joinedAt >= STABLE) this.#retry = 0;
    this.#joinedAt = 0;
    const wait = delay ?? RETRY[Math.min(this.#retry++, RETRY.length - 1)];
    // After a failure the token may be the problem (expired, realm restarted): get a new one.
    this.#timer = setTimeout(() => this.#open(delay === undefined), wait);
  }

  #schedule() {
    if (!this.me || this.#sendTimer) return;
    if (JSON.stringify(this.state) === this.#sent) return;
    const wait = Math.max(0, this.#lastSend + SEND_EVERY - Date.now());
    this.#sendTimer = setTimeout(() => this.#send(), wait);
  }

  async #send() {
    this.#sendTimer = null;
    const me = this.me;
    if (!me || this.#closed) return;
    const json = JSON.stringify(this.state);
    if (json === this.#sent) return; // changed and changed back while waiting
    this.#lastSend = Date.now();
    this.#sent = json;
    const body = { member: me.id, state: JSON.parse(json) };
    try {
      let res = await this.io.post('/room/state', body, await this.io.token(false));
      if (res.status === 401) res = await this.io.post('/room/state', body, await this.io.token(true));
      // 404: the realm no longer knows this member (it restarted): join again, at once if
      // the member was up for a while. A 404 right after joining means the realm doesn't
      // take what we send (e.g. an older realm), so back off instead of rejoining in a loop.
      if (res.status === 404 && this.me === me) this.#reconnect(Date.now() - this.#joinedAt >= STABLE ? 0 : undefined);
    } catch { /* offline for a moment: the next change tries again */ this.#sent = null; }
    this.#schedule();
  }
}
