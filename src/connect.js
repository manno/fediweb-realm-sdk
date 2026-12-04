// One realm connection per page, for any website: a blog, a portfolio, a shop, a gallery.
//
//   import { connect } from '…/fediweb-realm-sdk/src/connect.js';
//   const realm = await connect({ realm: 'https://realm.example', site: 'my-site' });
//   realm.interact({ id: 'kettle', name: 'Kettle', verb: 'use' });
//
// connect() opens an anonymous session (the visitor gets a pseudonym such as "Velvet Finch"),
// redeems a fediverse sign-in or a portal arrival from the address bar, and keeps the session
// alive while the tab is visible so the realm can count who is here. It announces nothing by
// itself: a public "arrived at <page>" is the site's choice, with { announce: true } or
// realm.arrive(). The custom elements (<realm-here>, <realm-signin>,
// <realm-guestbook>, <recently-here>) use the connection made here.
import { RealmTransport, MemoryTransport, anonymousVisitor, buildActivity } from './realm.js';

let resolveReady;
const ready = new Promise(resolve => { resolveReady = resolve; });
let started = null;

/** The page's connection, once connect() has been called (waits until then). */
export function connection() { return ready; }

/** True once connect() was called on this page. */
export function connecting() { return started !== null; }

/**
 * A page path as a realm place key: the realm allows A-Z a-z 0-9 . _ ~ / : - (max 200).
 * "/blog/über-uns/" becomes "/blog/-ber-uns/".
 */
export function placeKey(path = location.pathname) {
  let p = path;
  try { p = decodeURIComponent(path); } catch { /* keep it encoded */ }
  return (p.replace(/[^A-Za-z0-9._~/:-]/g, '-') || '/').slice(0, 200);
}

/** A page title as an activity name: no control characters, at most 120 characters. */
function cleanName(name) {
  return String(name ?? '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 120) || undefined;
}

/**
 * connect({ realm, site, ... }) -> Promise<Realm>
 *   realm      the realm server's URL; null or '' connects nowhere (activities stay in the page)
 *   site       this site's id in the realm's config (the realm checks the page's origin)
 *   name       the site's name in activities (default: the realm's own name for it)
 *   place      this page's place key (default: the path, see placeKey())
 *   placeName  this page's name (default: document.title)
 *   announce   announce the visit publicly: an Arrive activity with this page's key and title,
 *              in the realm's outbox, its live feed and its peers (default false). The legacy
 *              option arrive: true means the same.
 *   heartbeat  ms between keep-alive pings while the tab is visible (default 4 min, 0 = off)
 * Call it once per page. Later calls return the first connection.
 */
export function connect(opts = {}) {
  started ||= open(opts);
  return started;
}

async function open({
  realm, site, name, url = location.origin + '/',
  place = placeKey(), placeName = typeof document !== 'undefined' ? document.title : undefined,
  announce, arrive, heartbeat = 4 * 60_000,
} = {}) {
  announce = !!(announce ?? arrive);
  const base = realm ? String(realm).replace(/\/+$/, '') : null;
  if (base && !site) throw new Error('connect(): site is required (the site id in the realm config)');
  const transport = base ? new RealmTransport({ realm: base, siteId: site }) : new MemoryTransport();
  const visitor = anonymousVisitor();
  const siteInfo = { id: url, name: cleanName(name) ?? site ?? 'this site' };
  const arrival = (await transport.arrival) ?? null;

  const send = activity => Promise.resolve(transport.send(activity)).catch(err => console.warn('realm:', err.message));

  const conn = {
    /** The realm's URL, or null when not connected to one. */
    realm: base,
    /** This site's id in the realm. */
    site: site ?? null,
    transport,
    /** {origin: {name, realmName}, place} when the visitor came through a portal, else null. */
    arrival,
    /** The visitor's public pseudonym ("Velvet Finch"), once the realm answered. */
    get nick() { return transport.nick ?? null; },
    /** Their fediverse profile when signed in, else null. */
    get profile() { return transport.profile ?? null; },
    /** {nick, profile}, after connecting. */
    me: () => (transport.me ? transport.me() : Promise.resolve({ nick: null, profile: null })),
    /** Calls fn(profile | null) on sign-in and sign-out. Returns an unsubscribe function. */
    onProfile: fn => (transport.onProfile ? transport.onProfile(fn) : () => {}),
    signIn: (handle, o) => transport.signIn(handle, o),
    signOut: () => transport.signOut?.(),
    /** Announce that the visitor arrived at a place (a page, a section, a room). */
    arrive(key = place, placeName2 = placeName) {
      return send(buildActivity({ type: 'Arrive', site: siteInfo, visitor, place: { id: key, name: cleanName(placeName2) ?? key } }));
    },
    /**
     * The visitor used something: interact({ id: 'bell', name: 'Shop bell', verb: 'ring' }).
     * verb is lower-case (a-z, 0-9, - and _). A toggle can pass its new state as { on: true }.
     */
    interact(object, result) {
      return send(buildActivity({ type: 'Interact', site: siteInfo, visitor, object, result }));
    },
    /** Who is where, as far as pages announced it: see RealmTransport.presence(). Empty without a realm. */
    presence: (o = {}) => (transport.presence ? transport.presence({ site, ...o }) : Promise.resolve([])),
    /** How many are connected, announced or not: this site, or the realm with { site: null }. 0 without a realm. */
    connected: (o = {}) => (transport.connected ? transport.connected({ site: 'site' in o ? o.site ?? undefined : site }) : Promise.resolve(0)),
    /** Follow public activities in the realm: see RealmTransport.watch(). */
    watch: (filter, fn, o) => (transport.watch ? transport.watch(filter, fn, o) : () => {}),
    /** A live room of this site (who else is here right now): see room.js. Null without a realm. */
    room: (name, o) => transport.room?.(name, o) ?? null,
    /** A group of the realm (persistent shared data): see group.js. Null without a realm. */
    group: (id, o) => transport.group?.(id, o) ?? null,
  };

  // A portal arrival was already published by the realm; don't announce it twice.
  /** Settles once the realm knows this visitor is here (so connected() counts them). */
  conn.ready = announce && !(arrival?.place && arrival.place === place)
    ? conn.arrive()
    : (base ? transport.me().then(() => {}, () => {}) : Promise.resolve());
  /** Old name of ready. */
  conn.arrived = conn.ready;

  if (base && heartbeat > 0 && typeof document !== 'undefined') {
    setInterval(() => {
      if (document.visibilityState === 'visible') transport.ping().catch(() => {});
    }, heartbeat);
  }

  resolveReady(conn);
  return conn;
}
