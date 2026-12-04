// A live room of a site: who else is here right now, and what they share. See room.js.

/** Another visitor in the room (or this tab, as Room.me). */
export interface Member<S = Record<string, unknown>> {
  id: string;
  /** Fediverse display name when signed in, else the pseudonym ("Velvet Finch"). */
  name: string;
  anonymous: boolean;
  handle?: string;
  avatar?: string;
  url?: string;
  /** Whatever their page last put in its room state (opaque to the realm); missing until then. */
  state?: S;
}

export type RoomStatus = 'connecting' | 'open' | 'closed';
export interface ShardInfo { id: string; n: number; size: number }
export interface RoomMessage { from: string; data: unknown; direct?: true }

export class Room<S extends Record<string, unknown> = Record<string, unknown>> {
  /** The room's name ('' = the site's room). */
  readonly name: string;
  /** Everyone else in your shard of the room, by member id. */
  readonly members: Map<string, Member<S>>;
  /** This tab's own member, once connected. */
  readonly me: Member<S> | null;
  readonly status: RoomStatus;
  /** Your own state, as last given to setState()/patch(). */
  readonly state: S;
  /** Your shard of the room. */
  readonly shard: ShardInfo | null;
  /** How many shards the room has. */
  readonly shards: number;
  readonly shardSize: number | null;
  /** True while the leave/join events of a move to another shard are emitted. */
  readonly resharding: boolean;
  /** Replace your state: a JSON object of at most 1 KB, sent ~10 times a second at most. */
  setState(state: S): void;
  /** Change some keys of your state; null or undefined removes a key. */
  patch(partial: Partial<{ [K in keyof S]: S[K] | null }>): void;
  /** Send JSON (≤ 16 KB) to one member of your shard, or to everyone else without `to`. */
  send(data: unknown, to?: string): Promise<void>;
  /** Move to a shard with more people now, taking along these members of your shard. Rejects when there's none with room. */
  findMorePeople(withIds?: Iterable<string>): Promise<{ shard: ShardInfo; moved: number }>;
  on(type: 'join' | 'state' | 'update' | 'leave', fn: (m: Member<S>) => void): () => void;
  on(type: 'open', fn: (members: Member<S>[]) => void): () => void;
  on(type: 'status', fn: (s: RoomStatus) => void): () => void;
  on(type: 'message', fn: (m: RoomMessage) => void): () => void;
  on(type: 'shards', fn: (s: { count: number; shard: ShardInfo }) => void): () => void;
  on(type: 'reshard', fn: (shard: ShardInfo) => void): () => void;
  close(): void;
}
