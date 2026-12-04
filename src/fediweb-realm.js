// The one-line way in: add the realm's social layer to any web page.
//
//   <script type="module" src="https://…/fediweb-realm-sdk/src/fediweb-realm.js"
//           data-realm="https://realm.example" data-site="my-site"></script>
//
// Then put any of these anywhere in the page:
//   <realm-here></realm-here>              who is here right now
//   <realm-signin></realm-signin>          sign in with a fediverse account
//   <realm-guestbook book="main"></realm-guestbook>
//   <recently-here limit="6"></recently-here>
//
// Script attributes (all optional except realm and site):
//   data-realm       the realm server
//   data-site        this site's id in the realm's config
//   data-name        the site's name in activities
//   data-place       this page's place key (default: the path)
//   data-place-name  this page's name (default: the <title>)
//   data-announce="visit"  announce each page view publicly ("Velvet Finch arrived at <title>").
//                          Without it the page connects quietly: pseudonym, counts, elements.
// <meta name="fediweb:realm" content="…"> and <meta name="fediweb:site" content="…"> work too,
// and ?realm=… in the address overrides the realm while developing (?realm=none: no realm).
//
// From page code: `const realm = await window.fediweb.connection()`, or import this module
// and use what it exports (the whole SDK).
import { connect, connection, connecting, placeKey } from './connect.js';

export * from './realm.js';
export { connect, connection, connecting, placeKey } from './connect.js';
export { mountGuestbook } from './guestbook.js';
export { Room } from './room.js';
export { Group } from './group.js';

function config() {
  const here = import.meta.url.split(/[?#]/)[0];
  const tag = [...document.querySelectorAll('script[src]')].find(s => s.src.split(/[?#]/)[0] === here);
  const d = tag?.dataset ?? {};
  const meta = n => document.querySelector(`meta[name="fediweb:${n}"]`)?.content || undefined;
  const params = new URLSearchParams(location.search);
  let realm = d.realm ?? meta('realm');
  if (params.has('realm')) realm = ['', 'none'].includes(params.get('realm')) ? null : params.get('realm');
  const site = d.site ?? meta('site');
  if (realm === undefined && !site) return null; // not configured here: the page calls connect() itself
  return {
    realm, site, name: d.name ?? meta('name'),
    ...(d.place ? { place: d.place } : {}),
    ...(d.placeName ? { placeName: d.placeName } : {}),
    // data-arrive="true" is the old spelling of data-announce="visit".
    announce: (d.announce ?? meta('announce')) === 'visit' || d.arrive === 'true',
  };
}

const cfg = config();
if (cfg) connect(cfg).catch(err => console.error('fediweb realm:', err.message));
window.fediweb = { connect, connection, placeKey };

// Define the elements after connect() started, so they find the connection.
await import('./elements.js');
await import('./recently-here.js');
