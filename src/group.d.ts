export interface GroupItem {
  id: string;
  /** The item's ActivityPub id. */
  uri: string;
  group: string;
  type: 'Note' | 'Data';
  context: string;
  content?: string;
  data?: unknown;
  key?: string;
  /** The site whose page it was written from. */
  site: string;
  author: { actor: string; name: string; handle: string; avatar?: string; url?: string };
  published: string;
  updated?: string;
}

export type GroupEvent =
  | { type: 'item'; item: GroupItem }
  | { type: 'remove'; id: string; context: string }
  | { type: 'reconnect' };

export class Group {
  constructor(io: { realm: string; token(force?: boolean): Promise<string> }, id: string, options?: { EventSource?: typeof EventSource });
  readonly id: string;
  list(o?: { context?: string; limit?: number; author?: string }): Promise<GroupItem[]>;
  add(item: { type?: 'Note'; content: string; context?: string } | { type?: 'Data'; data: unknown; context?: string; key?: string }): Promise<GroupItem>;
  update(key: string, data: unknown, o?: { context?: string }): Promise<GroupItem>;
  remove(id: string): Promise<{ ok: true }>;
  watch(fn: (ev: GroupEvent) => void, o?: { context?: string }): () => void;
}
