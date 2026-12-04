/**
 * fediweb realm SDK: the interactive layer for websites.
 *
 * Connects a web page to a realm server: an anonymous session with a pseudonym, fediverse
 * sign-in, activities (Arrive at a page, Interact with something on it), presence, groups,
 * links between sites, and the realm's public stream. No build step, no dependencies.
 *
 * Privacy rule: every activity is built by `buildActivity()` from an allow-list of fields
 * (who, which site, which place or object, a toggle's on/off), and the realm accepts nothing
 * else, so a page's own data (layout, positions, ...) has no way into activities.
 */

import { Room } from './room.js';
import { Group } from './group.js';

/* ------------------------------------------------------------------ */
/* Visitor session: anonymous now, room for a profile later            */
/* ------------------------------------------------------------------ */

export function anonymousVisitor() {
  let id;
  try { id = sessionStorage.getItem('spatial.visitor'); } catch { /* storage blocked */ }
  if (!id) {
    id = 'anon:' + (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
    try { sessionStorage.setItem('spatial.visitor', id); } catch { /* ignore */ }
  }
  // `profile` stays null for anonymous visitors; a realm login can fill it later.
  return { id, anonymous: true, profile: null };
}

/* ------------------------------------------------------------------ */
/* Transports: where federated activities go                           */
/* ------------------------------------------------------------------ */

/** Keeps activities in memory. Good for demos and tests. */
export class MemoryTransport {
  constructor() { this.sent = []; }
  async send(activity) { this.sent.push(activity); }
}

/**
 * Talks to a realm server (fediweb-realm-server):
 *   POST {realm}/sessions {siteId}         -> anonymous session token (origin-locked, 15 min)
 *   POST {realm}/portal/arrive {token}     -> session for a visitor who came through a portal
 *   POST {realm}/events {type: "arrive" | "interact", ...}
 *   POST {realm}/portal/{portalId}/enter   -> {url} on the destination site
 *   GET  {realm}/stream (SSE)              -> watch(): public activities of every site in the realm
 *   GET  {realm}/api/presence              -> presence(): who is where right now
 *   POST {realm}/auth/start {handle}       -> signIn(): off to the person's fediverse server
 *   POST {realm}/auth/redeem {token}       -> back with #signin=<token>: a signed-in session
 *   GET  {realm}/room (SSE) + POST /room/state, /room/send -> room(): who else is here, live
 * The realm only knows arrivals and interactions, so Leave stays local.
 *
 * Sign-in: after redeem the realm hands out a `resume` token (30 days), kept in localStorage
 * per realm, so reloads stay signed in. `profile` is {name, avatar, handle, actor, url} or null;
 * `nick` is the pseudonym everyone else sees in public activities ("Velvet Finch").
 */
export class RealmTransport {
  constructor({ realm, siteId, handoff = takeHandoffToken(), signin = takeFragmentParam('signin') }) {
    this.realm = realm.replace(/\/$/, '');
    this.siteId = siteId;
    this.session = null;
    this.handoff = handoff;
    this.signin = signin;
    /** Message when the trip to the person's server ended without signing in, else null. */
    this.signInError = takeFragmentParam('signin-error');
    /** Resolves to {origin: {name, realmName}} when this visit started at a portal, else null. */
    this.arrival = handoff
      ? this.#token().then(() => {
        const s = this.session;
        if (!s.origin) return null;
        // The realm returns the place as `place` and inside the published `arrive` activity.
        return { origin: s.origin, place: placeKey(s.arrive?.location?.id ?? s.place?.id ?? s.place?.ID ?? s.place) };
      }, () => null)
      : Promise.resolve(null);
  }

  async #post(path, body, token) {
    return fetch(`${this.realm}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  }

  async #token(force = false) {
    if (!force && this.session && Date.parse(this.session.expiresAt) - Date.now() > 30_000) return this.session.token;
    this.#pending ||= (async () => {
      let res;
      if (this.signin) {
        const token = this.signin;
        this.signin = null; // single use
        res = await this.#post('/auth/redeem', { token });
        if (res.ok) {
          const body = await res.json();
          this.#resume = body.resume;
          this.#setSession(body);
          return body.token;
        }
        this.signInError = `sign-in failed (${res.status})`;
        res = null;
      }
      if (this.handoff) {
        const token = this.handoff;
        this.handoff = null; // a handoff token is single-use
        res = await this.#post('/portal/arrive', { token });
        if (!res.ok) res = null; // expired or already used: fall back to a fresh session
      }
      // Still valid: refresh it, so the visitor keeps their id and pseudonym.
      if (!res && this.session && Date.parse(this.session.expiresAt) > Date.now() + 2_000) {
        const r = await this.#post('/sessions/refresh', {}, this.session.token).catch(() => null);
        if (r?.ok) {
          const body = await r.json();
          this.#setSession({ ...this.session, token: body.token, expiresAt: body.expiresAt });
          return body.token;
        }
      }
      const resume = this.#resume;
      res ||= await this.#post('/sessions', resume ? { siteId: this.siteId, resume } : { siteId: this.siteId });
      if (!res.ok) throw new Error(`realm refused session: ${res.status} ${await res.text()}`);
      const body = await res.json();
      if (body.resumeError) this.#resume = null; // expired or from another realm secret
      if (body.resume) this.#resume = body.resume; // arrived signed in through a portal
      // A refresh of a signed-in session keeps the profile even if the realm restarted.
      this.#setSession(body);
      return body.token;
    })().finally(() => { this.#pending = null; });
    return this.#pending;
  }
  #pending = null;

  #setSession(s) {
    const before = JSON.stringify(this.session?.profile ?? null);
    this.session = s;
    if (JSON.stringify(s.profile ?? null) !== before) for (const fn of this.#profileListeners) fn(this.profile);
  }
  #profileListeners = new Set();

  get #resumeKey() { return `fediweb.resume:${this.realm}`; }
  get #resume() { try { return localStorage.getItem(this.#resumeKey); } catch { return null; } }
  set #resume(v) {
    try { v ? localStorage.setItem(this.#resumeKey, v) : localStorage.removeItem(this.#resumeKey); } catch { /* storage blocked */ }
  }

  /** The signed-in fediverse profile, or null for an anonymous visitor. */
  get profile() { return this.session?.profile ?? null; }
  /** The visitor's public pseudonym ("Velvet Finch"), once connected. */
  get nick() { return this.session?.nick ?? null; }

  /** Connects (redeeming #signin= or a stored sign-in) and returns {nick, profile}. */
  async me() {
    await this.#token();
    return { nick: this.nick, profile: this.profile };
  }

  /**
   * Tell the realm this visitor is still around (renews the session), so presence() keeps
   * counting them. A page that is only being read has no other traffic; connect() calls this every few
   * minutes while the page is visible.
   */
  async ping() {
    await this.#token(!!this.session);
  }

  /**
   * Who is where in the realm right now, as far as pages announced it: [{visitor, site, place:
   * {id, name}, since, lastSeen}], newest first. Visitors on pages that announce nothing are
   * not listed (see connected() to count them). activeWithin (ms, default 5 min) drops visitors who went quiet; site filters to one
   * site id (default: all sites of the realm).
   */
  async presence({ site, activeWithin = 5 * 60_000 } = {}) {
    const res = await fetch(`${this.realm}/api/presence`);
    if (!res.ok) throw new Error(`presence: ${res.status}`);
    const since = Date.now() - activeWithin;
    return (await res.json()).visitors.filter(v => (!site || v.site === site) && Date.parse(v.lastSeen) >= since);
  }

  /**
   * How many visitors are connected right now (seen in the last 5 minutes), announced or not:
   * on one site, or on every site of the realm when site is omitted. Quiet pages count too; they
   * just don't say where the visitor is. Falls back to the announced visitors on an older realm.
   */
  async connected({ site } = {}) {
    const res = await fetch(`${this.realm}/api/presence`);
    if (!res.ok) throw new Error(`presence: ${res.status}`);
    const body = await res.json();
    if (!body.connected) return body.visitors.filter(v => !site || v.site === site).length;
    return site ? (body.connected[site] ?? 0) : Object.values(body.connected).reduce((a, b) => a + b, 0);
  }

  /** Calls fn(profile | null) whenever the visitor signs in or out. Returns an unsubscribe function. */
  onProfile(fn) { this.#profileListeners.add(fn); return () => this.#profileListeners.delete(fn); }

  /**
   * Sign in with a fediverse account, e.g. "alice@mastodon.social". Mastodon-style servers
   * (Mastodon, GoToSocial, Akkoma, Pixelfed, Friendica): the browser goes to the person's
   * server and comes back to returnTo (default: this page) signed in. Throws with the realm's
   * message when that server can't be used.
   *
   * Servers without Mastodon-style sign-in (Lemmy, Misskey, Hubzilla, ...), or method: 'code',
   * resolve to {method: 'code', code, to, message, done, cancel}: show `message` ("@realm@host
   * 4F7-K2Q") and ask the person to send it as a direct message from their account. `done`
   * resolves with the profile once the realm got it (onProfile fires too), or rejects when the
   * code expires or cancel() is called.
   */
  async signIn(handle, opts = {}) {
    const o = typeof opts === 'string' ? { returnTo: opts } : opts;
    const returnTo = o.returnTo ?? location.href.split('#')[0];
    for (const force of [false, true]) {
      const res = await this.#post('/auth/start', { handle, returnTo, method: o.method }, await this.#token(force));
      if (res.status === 401) continue;
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `sign-in refused: ${res.status}`);
      if (body.method === 'code') return this.#waitForCode(body);
      location.assign(body.url);
      return { method: 'oauth', url: body.url };
    }
    throw new Error('sign-in refused: session expired');
  }

  #waitForCode(start) {
    let stopped = false, timer;
    const done = new Promise((resolve, reject) => {
      const until = Date.now() + (start.expiresIn ?? 600) * 1000;
      const tick = async () => {
        if (stopped) return reject(new Error('sign-in cancelled'));
        if (Date.now() > until) return reject(new Error('the code expired, ask for a new one'));
        try {
          const res = await this.#post('/auth/code', { code: start.code }, await this.#token());
          const body = await res.json().catch(() => ({}));
          if (res.status === 410) return reject(new Error(body.error || 'the code expired'));
          if (res.ok && body.status === 'ok') {
            const r = await this.#post('/auth/redeem', { token: body.token });
            const s = await r.json();
            if (!r.ok) return reject(new Error(s.error || `sign-in failed: ${r.status}`));
            this.#resume = s.resume;
            this.#setSession(s);
            return resolve(this.profile);
          }
        } catch { /* network hiccup: try again */ }
        timer = setTimeout(tick, 2500);
      };
      timer = setTimeout(tick, 1500);
    });
    done.catch(() => {});
    return { ...start, done, cancel() { stopped = true; clearTimeout(timer); } };
  }

  /** Back to anonymous, here and on the next reload. */
  async signOut() {
    this.#resume = null;
    if (!this.session) return;
    await this.#post('/auth/signout', {}, await this.#token()).catch(() => {});
    this.#setSession({ ...this.session, profile: null });
  }

  /**
   * Travel as yourself: a signed-in visitor's profile crosses portals to peered realms only when
   * this is on (default off, remembered per realm in localStorage). The pseudonym always crosses.
   */
  get travelAsMe() { try { return localStorage.getItem(`fediweb.travelAsMe:${this.realm}`) === '1'; } catch { return false; } }
  set travelAsMe(on) { try { localStorage.setItem(`fediweb.travelAsMe:${this.realm}`, on ? '1' : '0'); } catch { /* storage blocked */ } }

  /**
   * A group of the realm: persistent shared data its sites read and write together (see
   * group.js). The realm's config defines the groups; only signed-in visitors write.
   */
  group(id, options = {}) {
    return new Group({ realm: this.realm, token: force => this.#token(force) }, id, options);
  }

  /**
   * Join a live room of this site: everyone else in it right now, with names and whatever
   * state their page shares (see room.js). name: '' (default) is the site's room. Room state
   * and messages go only to the others there, never into activities. close() leaves.
   */
  room(name = '', options = {}) {
    if (typeof name === 'object' && name) { options = name; name = ''; }
    return new Room({
      realm: this.realm,
      token: force => this.#token(force),
      post: (path, body, token) => this.#post(path, body, token),
      onProfile: fn => this.onProfile(fn),
    }, { ...options, name });
  }

  /** Ask the realm for the portal's destination. Returns the URL to navigate to. */
  async enterPortal(portalId, { asMe = this.travelAsMe && !!this.profile } = {}) {
    for (const force of [false, true]) {
      const res = await this.#post(`/portal/${encodeURIComponent(portalId)}/enter`, asMe ? { asMe: true } : {}, await this.#token(force));
      if (res.status === 401) continue;
      if (!res.ok) throw new Error(`portal refused: ${res.status} ${await res.text()}`);
      return (await res.json()).url;
    }
    throw new Error('portal refused: session expired');
  }

  /** Map an SDK activity to the realm's small event vocabulary. Keys only, no coordinates. */
  static toRealmEvent(a) {
    const key = id => id.slice(id.indexOf('#') + 1);
    if (a.type === 'Arrive') return { type: 'arrive', place: key(a.target.id), name: a.target.name };
    if (a.type === 'Interact') {
      const ev = { type: 'interact', object: key(a.object.id), action: a.object.verb, name: a.object.name };
      // A toggle's new state goes along so other sites can follow it; counts stay in the page.
      if (typeof a.result?.on === 'boolean') ev.result = { on: a.result.on };
      return ev;
    }
    return null;
  }

  /**
   * Follow public activities of any site in this realm (see Space.watch). Opens the realm's
   * public SSE stream; with replay, the realm first sends what it still has. Returns a
   * function that stops watching.
   */
  watch(filter, fn, { replay = true } = {}) {
    const each = ev => {
      const item = realmItem(JSON.parse(ev.data));
      if (item && matches(filter, item)) fn(item);
    };
    if (replay) {
      const es = new EventSource(`${this.realm}/stream?lastEventId=0`);
      es.addEventListener('activity', each);
      return () => es.close();
    }
    // Live-only watchers share one stream: browsers allow only ~6 connections per host over
    // HTTP/1.1, and a page with a badge, a live feed and its own watch would use them all up.
    this.#live ??= { es: new EventSource(`${this.realm}/stream`), n: 0 };
    const live = this.#live;
    live.n++;
    live.es.addEventListener('activity', each);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      live.es.removeEventListener('activity', each);
      if (--live.n === 0) { live.es.close(); if (this.#live === live) this.#live = null; }
    };
  }
  #live = null;

  async send(activity) {
    const event = RealmTransport.toRealmEvent(activity);
    if (!event) return;
    for (const force of [false, true]) {
      const res = await this.#post('/events', event, await this.#token(force));
      if (res.status !== 401) {
        if (!res.ok) throw new Error(`realm rejected event: ${res.status} ${await res.text()}`);
        return;
      }
    }
  }
}

/**
 * A realm activity reduced to what pages need: {type, site, object, place, action, on,
 * published, visitor, activity}. site is the realm's site id, object and place are keys.
 */
export function realmItem(a) {
  const parse = (v, kind) => {
    const uri = typeof v === 'string' ? v : v?.id;
    const m = uri?.match(new RegExp(`/sites/([^/]+)/${kind}/([^/]+)$`));
    return m ? { site: decodeURIComponent(m[1]), key: decodeURIComponent(m[2]) } : null;
  };
  const obj = parse(a.object, 'objects');
  const place = parse(a.type === 'Travel' ? a.origin : a.location, 'places');
  const site = obj?.site ?? place?.site ?? null;
  if (!site) return null;
  return {
    type: a.type, site, object: obj?.key ?? null, place: place?.key ?? null,
    action: a.action ?? null, on: typeof a.result?.on === 'boolean' ? a.result.on : null,
    published: a.published, visitor: typeof a.actor === 'string' ? a.actor : a.actor?.id, activity: a,
  };
}

function matches(filter = {}, item) {
  const ok = (want, v) => want === undefined || (Array.isArray(want) ? want.includes(v) : want === v);
  return ok(filter.site, item.site) && ok(filter.object, item.object) && ok(filter.type, item.type) && ok(filter.action, item.action);
}

/** The realm names places by URI (…/sites/<site>/places/<encoded key>); the SDK uses the key. */
function placeKey(place) {
  const uri = typeof place === 'string' ? place : place?.id;
  if (!uri) return null;
  return decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1));
}

/** Reads and strips #handoff=<token> from the address bar, so it is not bookmarked or shared. */
export function takeHandoffToken() { return takeFragmentParam('handoff'); }

/** Reads and strips one #key=value from the address bar (#handoff=, #signin=, #signin-error=). */
export function takeFragmentParam(key) {
  if (typeof location === 'undefined') return null;
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get(key);
  if (!token) return null;
  params.delete(key);
  const rest = params.toString();
  history.replaceState(null, '', location.pathname + location.search + (rest ? '#' + rest : ''));
  return token;
}

/* ------------------------------------------------------------------ */
/* Activity construction (the privacy boundary)                        */
/* ------------------------------------------------------------------ */

/**
 * Build an ActivityStreams-flavoured activity from allow-listed fields only.
 * A page's own descriptions of places and objects may carry layout data; none of that is copied.
 */
export function buildActivity({ type, site, visitor, place, object, result }) {
  const activity = {
    '@context': 'https://www.w3.org/ns/activitystreams',
    type,
    id: `urn:uuid:${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`,
    published: new Date().toISOString(),
    actor: { id: visitor.id, type: 'Person', anonymous: visitor.anonymous },
    site: { id: site.id, name: site.name },
  };
  if (place) activity.target = { type: 'Place', id: `${site.id}#${place.place ?? place.id}`, name: place.name, ...(place.url ? { url: place.url } : {}) };
  if (object) activity.object = { type: 'Object', id: `${site.id}#${object.id}`, name: object.name, verb: object.verb };
  if (result !== undefined) activity.result = result;
  return activity;
}

