/** A trip or arrival as shown by <recently-here>. */
export interface RecentlyHereItem {
  activity: { id: string; type: string; summary?: string; published: string; [k: string]: unknown };
  source: 'local' | 'peer';
  sourceName: string;
}

/**
 * <recently-here realm="https://realm.example" limit="8"></recently-here>
 * Shows arrivals and portal trips in a realm and its peers, live via SSE
 * (GET {realm}/api/recent and {realm}/api/recent/stream).
 * Theme with --rh-bg, --rh-fg, --rh-muted, --rh-accent, --rh-radius, --rh-font.
 * Fires `recently-here:item` (detail: RecentlyHereItem) for each new live item.
 */
export declare class RecentlyHere extends HTMLElement {
  readonly realm: string;
  readonly limit: number;
}

declare global {
  interface HTMLElementTagNameMap { 'recently-here': RecentlyHere }
  interface HTMLElementEventMap { 'recently-here:item': CustomEvent<RecentlyHereItem> }
}
