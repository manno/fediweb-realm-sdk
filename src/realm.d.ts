// fediweb realm SDK: the social core. See README.md.
import type { Room } from './room.js';
import type { Group } from './group.js';
export type { Group, GroupItem, GroupEvent } from './group.js';
export type { Room, Member, RoomStatus, RoomMessage, ShardInfo } from './room.js';
export type Visibility = 'public' | 'private';

export interface Visitor { id: string; anonymous: boolean; profile: null | { name?: string; avatar?: string; [k: string]: unknown } }
export interface SiteInfo { id: string; name: string }
/** A place as activities name it: usually a page, or a section of one. */
export interface PlaceRef { id: string; name: string; place?: string; url?: string }
/** A thing visitors use: a lamp, a bell, a guestbook. verb is lower-case, e.g. "ring". */
export interface ObjectRef { id: string; name: string; verb: string }

export interface PresenceEntry {
  visitor: string;
  site: string;
  place: { id: string; site: string; key: string; name: string };
  since: string;
  lastSeen: string;
}

/** What leaves the browser. Built from an allow-list of fields. */
export interface Activity {
  '@context': 'https://www.w3.org/ns/activitystreams';
  type: 'Arrive' | 'Leave' | 'Interact';
  id: string; published: string;
  actor: { id: string; type: 'Person'; anonymous: boolean };
  site: SiteInfo;
  target?: { type: 'Place'; id: string; name: string; url?: string };
  object?: { type: 'Object'; id: string; name: string; verb: string };
  result?: Record<string, unknown>;
}
export type LocalActivity = Activity & { visibility: Visibility };

export interface Transport {
  send(activity: Activity): void | Promise<void>;
  enterPortal?(portalId: string): Promise<string>;
  watch?(filter: WatchFilter, fn: (item: RealmItem) => void, options?: { replay?: boolean }): () => void;
  arrival?: Promise<PortalArrival | null>;
}

/** A public realm activity as watch() delivers it. site is a realm site id; object/place are keys. */
export interface RealmItem {
  type: 'Arrive' | 'Interact' | 'Travel';
  site: string; object: string | null; place: string | null; action: string | null;
  /** result.on of a toggle, else null */
  on: boolean | null;
  published: string; visitor: string; activity: Record<string, unknown>;
}
type OneOrMany<T> = T | T[];
export interface WatchFilter { site?: OneOrMany<string>; object?: OneOrMany<string>; type?: OneOrMany<RealmItem['type']>; action?: OneOrMany<string> }
export class MemoryTransport implements Transport { sent: Activity[]; send(a: Activity): Promise<void> }
export interface PortalArrival { origin: { name?: string; realmName?: string; [k: string]: unknown }; place: string | null }
/** A visitor signed in with a fediverse account (copied from their home server). */
export interface Profile {
  actor: string;
  handle: string;
  name?: string;
  avatar?: string;
  url?: string;
  method: 'oauth' | 'code';
  verifiedAt: string;
  /** Set when a peered realm vouched for the profile at a portal. */
  via?: string;
}

export interface CodeSignIn {
  method: 'code';
  /** "4F7-K2Q" */
  code: string;
  /** The realm's handle, "@realm@realm.example" */
  to: string;
  /** What to send: `${to} ${code}` */
  message: string;
  expiresIn: number;
  done: Promise<Profile>;
  cancel(): void;
}

export class RealmTransport implements Transport {
  constructor(o: { realm: string; siteId: string; handoff?: string | null; signin?: string | null });
  /** Signed-in profile, null when anonymous (or not connected yet). */
  readonly profile: Profile | null;
  /** Public pseudonym, e.g. "Velvet Finch" (null until connected). */
  readonly nick: string | null;
  /** Set when the visitor came back from their server without signing in. */
  signInError: string | null;
  me(): Promise<{ nick: string | null; profile: Profile | null }>;
  onProfile(fn: (p: Profile | null) => void): () => void;
  /**
   * Mastodon-style servers: navigates there and resolves {method: 'oauth'}. Others (or
   * method 'code'): resolves a code to send as a direct message; `done` settles when it arrived.
   */
  signIn(handle: string, opts?: string | { returnTo?: string; method?: 'code' }): Promise<{ method: 'oauth'; url: string } | CodeSignIn>;
  signOut(): Promise<void>;
  /** Renew the session so presence() keeps counting this visitor. */
  ping(): Promise<void>;
  /** Who is in the realm now (optionally one site), active within the last activeWithin ms (default 5 min). */
  presence(o?: { site?: string; activeWithin?: number }): Promise<PresenceEntry[]>;
  /** How many sessions were seen in the last 5 minutes, announced or not (one site, or all). */
  connected(o?: { site?: string }): Promise<number>;
  /** Carry the signed-in profile through portals to peered realms (default off, remembered). */
  travelAsMe: boolean;
  /** A group of the realm: persistent shared data (see group.js). */
  group(id: string, options?: { EventSource?: typeof EventSource }): Group;
  /** Join a live room of this site ('' = the site's room): who else is here, and their room state. */
  room(name?: string, options?: { EventSource?: typeof EventSource }): Room;
  enterPortal(portalId: string, opts?: { asMe?: boolean }): Promise<string>;
  /** Resolves when the visit started with #handoff=<token>, else null. */
  readonly arrival: Promise<PortalArrival | null>;
  static toRealmEvent(a: Activity): { type: 'arrive'; place: string; name: string } | { type: 'interact'; object: string; action: string; name: string; result?: { on: boolean } } | null;
  send(a: Activity): Promise<void>;
  watch(filter: WatchFilter, fn: (item: RealmItem) => void, options?: { replay?: boolean }): () => void;
}


export function buildActivity(o: { type: Activity['type']; site: SiteInfo; visitor: Visitor; place?: PlaceRef; object?: ObjectRef; result?: Record<string, unknown> }): Activity;
export function anonymousVisitor(): Visitor;
export function takeHandoffToken(): string | null;
export function takeFragmentParam(key: string): string | null;
export function realmItem(activity: Record<string, unknown>): RealmItem | null;
