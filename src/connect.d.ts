import type { RealmTransport, MemoryTransport, PortalArrival, Profile, CodeSignIn, ObjectRef, PresenceEntry, WatchFilter, RealmItem, Room, Group } from './realm.js';

export interface ConnectOptions {
  /** The realm server's URL; null or '' connects nowhere (activities stay in the page). */
  realm: string | null | undefined;
  /** This site's id in the realm config (the realm checks the page's origin). */
  site?: string;
  /** The site's name in activities. */
  name?: string;
  /** This page's place key (default: placeKey(location.pathname)). */
  place?: string;
  /** This page's name (default: document.title). */
  placeName?: string;
  /** Announce the visit publicly as an Arrive activity (default false: connect quietly). */
  announce?: boolean;
  /** @deprecated old name of announce. */
  arrive?: boolean;
  /** ms between keep-alive pings while the tab is visible (default 240000, 0 = off). */
  heartbeat?: number;
}

export interface Realm {
  readonly realm: string | null;
  readonly site: string | null;
  readonly transport: RealmTransport | MemoryTransport;
  readonly arrival: PortalArrival | null;
  /** Settles once the realm knows this visitor is here. */
  readonly ready: Promise<void>;
  /** @deprecated old name of ready. */
  readonly arrived: Promise<void>;
  readonly nick: string | null;
  readonly profile: Profile | null;
  me(): Promise<{ nick: string | null; profile: Profile | null }>;
  onProfile(fn: (p: Profile | null) => void): () => void;
  signIn(handle: string, opts?: string | { returnTo?: string; method?: 'code' }): Promise<{ method: 'oauth'; url: string } | CodeSignIn>;
  signOut(): Promise<void>;
  arrive(place?: string, name?: string): Promise<void>;
  interact(object: ObjectRef, result?: { on: boolean } | Record<string, unknown>): Promise<void>;
  /** Visitors on pages that announced themselves; quiet ones aren't listed. */
  presence(o?: { site?: string; activeWithin?: number }): Promise<PresenceEntry[]>;
  /** How many are connected right now, announced or not: this site, or the realm with { site: null }. */
  connected(o?: { site?: string | null }): Promise<number>;
  watch(filter: WatchFilter, fn: (item: RealmItem) => void, options?: { replay?: boolean }): () => void;
  /** A group of the realm: persistent shared data (see group.js). */
  group(id: string, options?: { EventSource?: typeof EventSource }): Group | null;
  /** A live room of this site ('' = the site's room); null without a realm. */
  room(name?: string, options?: { EventSource?: typeof EventSource }): Room | null;
}

export function connect(opts: ConnectOptions): Promise<Realm>;
export function connection(): Promise<Realm>;
export function connecting(): boolean;
export function placeKey(path?: string): string;
