import type { RealmTransport } from './realm.js';

export function mountGuestbook(
  el: HTMLElement,
  transport: RealmTransport,
  options?: {
    /** The realm group (kind Note); default "<site>-guestbook". */
    group?: string;
    /** Which context of the group, e.g. "inn"; default "main". */
    context?: string;
    /** Old name of context. */
    book?: string;
    placeholder?: string;
    empty?: string;
    limit?: number;
  },
): { refresh(): Promise<void>; destroy(): void };
