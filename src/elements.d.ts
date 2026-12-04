/** <realm-here scope="site|page|realm" one="{n} visitor here" many="{n} visitors here" none="…"> */
export declare class RealmHere extends HTMLElement {}
/** <realm-signin placeholder="you@your.server"> */
export declare class RealmSignin extends HTMLElement {}
/** <realm-guestbook group="site-guestbook" context="main" placeholder="…" empty="…" limit="30"> (book: old name of context) */
export declare class RealmGuestbook extends HTMLElement {}

declare global {
  interface HTMLElementTagNameMap { 'realm-here': RealmHere; 'realm-signin': RealmSignin; 'realm-guestbook': RealmGuestbook }
  interface HTMLElementEventMap { 'realm-here:change': CustomEvent<{ count: number; visitors: import('./realm.js').PresenceEntry[] }> }
}
