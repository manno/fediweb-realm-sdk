# fediweb realm SDK

**Make your website a place people meet.** Show who else is reading right now, let visitors
sign in with their fediverse account, keep a guestbook, and let the things people do on your
pages, like ringing a bell or lighting a lamp, be seen live by everyone else.

It is made for ordinary websites: a blog, a portfolio, a gallery, a small shop. Your pages stay
text and images, your site stays static, and you add one script tag and a few HTML elements.
The SDK needs no backend of your own, no build step and no dependencies.

```html
<script type="module" src="/fediweb-realm-sdk/src/fediweb-realm.js"
        data-realm="https://realm.example.org" data-site="my-site"></script>

<realm-here></realm-here>                         <!-- "3 readers here" -->
<realm-signin></realm-signin>                     <!-- "You are Velvet Finch · Sign in" -->
<realm-guestbook></realm-guestbook>               <!-- read by anyone, signed by fediverse users -->
<recently-here limit="6"></recently-here>         <!-- live: who arrived where -->
```

![A small blog with readers walking along the header, a sign-in chip, a guestbook and a live feed](examples/static-site/screenshot.png)

## What you can add

### Who is here

A badge says "3 readers here", for the whole site or for one page, and updates live. The count
can also drive your own CSS and art: a row of little figures, a crowd in a doorway, more lit
windows the busier the site gets.

### Names without accounts

The realm gives every visitor a pseudonym, such as *Velvet Finch*. Other visitors see that name,
and it stays the same while the visitor browses.

### Sign-in with an existing fediverse account

Visitors on Mastodon, GoToSocial, Akkoma, Pixelfed, Friendica and other servers with the
Mastodon API sign in with a click. People on other servers (Lemmy, Misskey, …) send the realm a
short code as a direct message. Sign-in needs no password or new account and is always
optional. Your page can then greet visitors by name, show their avatar, or offer things only
signed-in readers can do.

### Guestbooks and shared data

Anyone can read a guestbook; signed-in visitors write to it under their fediverse name and
avatar. A guestbook is one use of a realm *group*, data that the sites of a realm keep together:
notes, a high score per visitor, a vote, a lamp's last state. Each public group is also a
fediverse account, so people can follow it from Mastodon or GoToSocial and read new notes in
their timeline.

### Things to do, seen by everyone

A bell to ring, a lamp to switch on, a plant to water: one line of JavaScript reports it, and
every page of the realm can react live. The lamp lights up for everyone reading, and the bell
rings on the neighbour's site.

### Minigames

A memory game, a riddle or a coin to fish out of a fountain runs in your page. When someone
wins, one `interact()` tells the realm, and other pages can cheer, keep a leaderboard of
pseudonyms or open something for everyone.

### Events between sites

Ring the bell on one site and a light comes on in another; finish a game on a friend's blog and
a door opens on yours. Each site stays a static page, and the realm carries the event between
them.

### Live rooms

The people reading the same site, or one part of it, form a live room. Each page can share a
small state with the others and send them messages, for example a chat line. The realm relays
both and stores neither.

### ActivityPub underneath

Every announced arrival and interaction is an ActivityStreams activity in the realm's
ActivityPub outbox. Realms federate like fediverse servers (WebFinger, signed inboxes, Follow),
so what happens on your site can reach sites on other realms. `<recently-here>` shows who
arrived where, across your site, the other sites of the realm and the realms it federates
with.

## Realms

The social part lives on a **realm**: a small server that a person, a family, a group of
friends or a company runs for the sites they like, much like a Mastodon instance. Sites on the
same realm share visitors, live feed and guestbooks, and realms federate with each other the
way fediverse servers do. Running your own is one Go binary, `realmd`, from
fediweb-realm-server.

## What is shared, and with whom

The SDK tells a realm that someone is here and, when your site says so, what they do. It uses
four channels, and your site decides which ones a page uses:

| Channel | What | Who sees it | Kept | Leaves the realm |
|---|---|---|---|---|
| **Connection** | that a browser has your site open, its pseudonym, and the fediverse account once signed in; a heartbeat every 4 minutes while the tab is visible | the realm and whoever runs it; everyone else only sees a count per site | while the session lives | no |
| **Announcements** | what you choose to announce: a page visit (`arrive()`, `data-announce="visit"`), "rang the bell" (`interact()`), portal trips | **public**: the realm's live feed and ActivityPub outbox, the realms it federates with and their visitors | the realm's recent-activity window | **yes**, federated |
| **Live room** | whatever state your page sends with `room()`, such as an avatar's position, while the page is open | the other visitors on the same site right now, and the realm | the latest value, in memory, gone when they leave | no |
| **Groups** | notes and data signed-in visitors write: guestbook entries, scores, votes | public, or only the group's sites | until deleted, or pushed out by newer items | **yes** for a public group's notes: they go to the group's fediverse followers; data items stay on the realm |

Anonymous visitors appear under their pseudonym ("Velvet Finch") in all four channels.
Signed-in visitors appear under their fediverse name, with handle and avatar, on everything they
do, including announcements that travel to other realms.

The realm is a server someone runs: like any website, it sees the visitor's IP address with
each request, and its operator can see everything that reaches it, room state included. Choose
a realm run by people you and your readers trust, or run your own.

What the SDK does not send: scrolling, mouse movement, or clicks you didn't report. Activities
are built from an allow-list of fields, so a stray property can't leak into an announcement.
Voice, when a page uses it, goes browser to browser and never through the realm. There are no
cookies; the session lives in `sessionStorage`, and a sign-in is remembered in `localStorage`
until the visitor signs out.

**Announcing is opt-in.** The script tag and `connect()` announce nothing by themselves. A
page that should say publicly "Velvet Finch arrived at *Example blog*" sets
`data-announce="visit"` (or calls `realm.arrive()`). Readers are counted either way.

## Add it to your site

### 1. Find a realm

Your site needs to be on a realm's list of sites before the realm accepts its visitors. Ask
whoever runs the realm to add an entry like this to its config, with the address your site is
served from:

```json
{ "id": "my-site", "name": "My site", "origins": ["https://my-site.example"], "url": "https://my-site.example/" }
```

For a guestbook, ask for a group too: `"groups": [{"id": "my-site-guestbook", "name":
"Guestbook", "sites": ["my-site"], "limits": {"perPersonDay": 5}}]`.

Running your own realm is one Go binary, `realmd`, from fediweb-realm-server.

### 2. Add the script

Copy `src/` from this repository to your site (for example to `/fediweb-realm-sdk/src/`) and
add one tag to every page, best in your base layout:

```html
<script type="module" src="/fediweb-realm-sdk/src/fediweb-realm.js"
        data-realm="https://realm.example.org" data-site="my-site"></script>
```

That alone connects each visitor and gives them a pseudonym. It announces nothing publicly
until you add `data-announce="visit"` (below). Serving
the files yourself keeps third-party JavaScript off your pages.

| Attribute | Meaning |
|---|---|
| `data-realm` | the realm's URL (required) |
| `data-site` | your site's id in the realm config (required) |
| `data-name` | your site's name in activities |
| `data-place` | this page's key in the realm (default: the path, e.g. `/blog/hello/`) |
| `data-place-name` | this page's name (default: its `<title>`) |
| `data-announce="visit"` | announce each page view publicly: the page path and title, in the realm's live feed, its outbox and the realms it federates with (default: off) |

While developing, `?realm=http://localhost:8081` in the address overrides the realm, and
`?realm=none` turns it off.

### 3. Put the elements where you want them

```html
<realm-here></realm-here>
<realm-here scope="page" one="{n} reader on this page" many="{n} readers on this page"></realm-here>
<realm-signin placeholder="you@your.server"></realm-signin>
<realm-guestbook empty="Be the first to sign!"></realm-guestbook>
<recently-here limit="6"></recently-here>
```

- **`<realm-here>`** counts visitors active in the last five minutes: on your whole site
  (`scope="site"`, the default) or on every site of the realm (`scope="realm"`), announced or
  not. `scope="page"` counts this page's readers and needs `data-announce="visit"`, since only
  an announced visit tells the realm which page someone is on. It sets `data-count` on itself and fires `realm-here:change` with
  `{count, visitors}`, so you can draw your own: a row of faces, a little crowd, a lit window.
- **`<realm-signin>`** shows the pseudonym and a *Sign in* button; once signed in, the avatar,
  name and *sign out*.
- **`<realm-guestbook>`** shows the entries of a guestbook and, for signed-in visitors, a form;
  new entries appear live. It uses the realm group `my-site-guestbook` (your site's id plus
  `-guestbook`), or the one you name with `group="…"`. One group can hold several books:
  `context="inn"`, `context="tower"` (default `main`). Entries are plain text, up to 500
  characters.
- **`<recently-here>`** is a live list of who arrived where, across the realm's sites and the
  realms it federates with.

The elements' own wording is English, or German on pages with `lang="de"`; attributes such as
`one`, `many` and `placeholder` override it.

### 4. Make it yours

The elements render into your page with plain class names and inherit your fonts and colours,
so your CSS decides how they look:

```css
realm-here .fw-here-dot { display: none; }
realm-here[data-count="1"]::after { content: " (just you)"; }
realm-signin button { font-family: "Press Start 2P", monospace; }
.fw-gb-entry { border-bottom: 2px dotted; padding-bottom: .5em; }
recently-here { --rh-bg: #fffdf7; --rh-accent: #d9673b; --rh-font: monospace; }
```

Classes: `.fw-here-dot`, `.fw-here-text` · `.fw-si-who`, `.fw-si-open`, `.fw-si-name`,
`.fw-si-avatar`, `.fw-si-code`, `.fw-si-link`, `.fw-si-err` · `.fw-gb`, `.fw-gb-list`,
`.fw-gb-entry`, `.fw-gb-avatar`, `.fw-gb-by`, `.fw-gb-text`, `.fw-gb-note`, `.fw-gb-err`.
`<recently-here>` uses a shadow root and is themed with the CSS variables `--rh-bg`,
`--rh-fg`, `--rh-muted`, `--rh-accent`, `--rh-radius` and `--rh-font`.

## Interactions from JavaScript

The script tag puts a small handle on `window.fediweb`; modules can import the same things.

```js
const realm = await window.fediweb.connection();
// or: import { connection } from '/fediweb-realm-sdk/src/fediweb-realm.js';
```

### Report what visitors do

```js
// Everyone in the realm can see it, under the visitor's pseudonym.
bell.onclick = () => realm.interact({ id: 'bell', name: 'Shop bell', verb: 'ring' });

// Something with an on/off state sends the new state along.
lamp.onclick = () => {
  lamp.classList.toggle('on');
  realm.interact({ id: 'lamp', name: 'Reading lamp', verb: 'toggle' }, { on: lamp.classList.contains('on') });
};
```

A minigame reports only its outcome; moves and scores stay in the page:

```js
game.addEventListener('won', () => realm.interact({ id: 'memory', name: 'Memory game', verb: 'solve' }));
// On any site of the realm: celebrate every win.
realm.watch({ object: 'memory', action: 'solve' }, item => confetti(item.activity.actor.name));
```

`verb` is a short lower-case word (`ring`, `toggle`, `water`, `pet`). Only public things should
be reported; anything you don't send stays in the page.

### React to what others do, live

```js
// The lamp is lit for everyone: follow its state, starting with the latest one.
realm.watch({ site: 'my-site', object: 'lamp' }, item => lamp.classList.toggle('on', item.on));

// Ding whenever anyone rings any bell on any site of the realm.
realm.watch({ action: 'ring' }, item => ding(item.site));

// Someone arrived on this page.
realm.watch({ type: 'Arrive', site: 'my-site' }, item => wave(item.activity.actor.name));
```

The filter takes `site`, `object`, `type` (`Arrive`, `Interact`, `Travel`) and `action`, each a
value or a list. `watch` first replays what the realm still remembers, then follows live, and
returns a function that stops it.

### Who is reading, your way

```js
document.querySelector('realm-here').addEventListener('realm-here:change', e => {
  drawCrowd(e.detail.count);                 // e.g. one figure per reader
});
const n = await realm.connected();            // readers on this site now, announced or not
const visitors = await realm.presence();     // announced ones: [{place: {key, name}, since, lastSeen}, ...]
```

### Who else is here, live

A live room is the people on your site (or one part of it) right now. Each of them can share a
small state with the others, and send them messages. The realm passes both along without
looking inside, keeps only each one's latest state while they're here, and stores, announces
or federates none of it. What the state means is up to your page: a "reading" flag, which
picture someone is looking at, an avatar's spot on a strip.

```js
const room = realm.room();                     // the site's room; realm.room('/gallery/') a room of its own
room.on('join',  m => addFace(m));             // {id, name, anonymous, handle?, avatar?, url?, state?}
room.on('state', m => updateFace(m));          // m.state: whatever their page last shared
room.on('update', m => renameFace(m));         // they signed in or out
room.on('leave', m => removeFace(m));
room.patch({ looking: 'sunset.jpg' });         // your state: a JSON object up to 1 KB, ~10 updates/s at most
room.send({ text: 'hi' });                     // a message to everyone else here; room.send(data, m.id) to one
room.on('message', ({ from, data }) => show(from, data));
```

`name` is the fediverse display name of signed-in visitors and the pseudonym of anonymous ones.
The room reconnects on its own and rejoins when the visitor signs in or out. `room.close()`
leaves.

A busy room splits into shards of 9 (the realm's `roomShardSize`), and you see only yours:
`room.shard` (`{n, size}`), `room.shards` (how many), `room.on('shards' | 'reshard', ...)`. Thin
shards merge after 10 minutes; `room.findMorePeople(ids)` moves you to a fuller shard right away,
together with the members you name.

### Shared data: groups

A group keeps notes and data for the sites of a realm: a guestbook, a high-score table, a poll,
the lamp everyone can switch. The realm operator sets groups up in the realm's config, with
the sites that may use them and limits (how many items, how many writes per person a day).
Anyone reads a public group; only signed-in visitors write, and every item carries their
fediverse name. `context` (a page, a book, a topic) and `key` are yours to choose.

```js
const g = realm.group('my-site-scores');
await g.add({ content: 'What a view!', context: '/tower/' });       // a note
await g.update('best', { ms: 812 }, { context: 'race' });             // your item with key "best": replaced each time
const top = await g.list({ context: 'race', limit: 50 });            // newest change first
// [{id, type: 'Note' | 'Data', context, content?, data?, key?, author: {name, handle, avatar, actor}, published, updated?}]
const stop = g.watch(ev => {                                          // {type: 'item', item} | {type: 'remove', id}
  if (ev.type === 'item') show(ev.item);
}, { context: 'race' });
await g.remove(item.id);                                              // your own items
```

Group items are ActivityPub objects of the group (`Note`, or data), announced in the group's
outbox. A public group is a fediverse account, `@my_site_scores@realm.example.org` (the id with
`_` for `-`): its followers on Mastodon or GoToSocial get each new note as a post by the group
that names the writer, and a delete when the note is removed. Data items stay on the realm.

### Signed-in visitors

```js
realm.nick;                       // "Velvet Finch", what everyone sees
realm.profile;                    // {name, handle, avatar, url} once signed in, else null
realm.onProfile(p => document.body.classList.toggle('member', !!p));
await realm.signIn('alice@mastodon.social');   // or let <realm-signin> do it
```

### Without the script tag

```js
import { connect } from '/fediweb-realm-sdk/src/connect.js';
import '/fediweb-realm-sdk/src/elements.js';   // only if you want the elements

const realm = await connect({ realm: 'https://realm.example.org', site: 'my-site' });
```

`src/realm.js` has the lower-level `RealmTransport` (sessions, sign-in, activities,
groups, `watch`, `presence`, `room`, and links between sites that carry the visitor along). Types
are in the `.d.ts` files next to each module.

## Examples

- [`examples/static-site/`](examples/static-site/): a blog page that lists what the realm adds,
  with its readers walking along the header (CSS keyframes), sign-in, a bell everyone hears, a guestbook and the live feed.
- [`examples/hugo/`](examples/hugo/): a partial and shortcodes for Hugo sites, with a
  step-by-step guide in [docs/hugo.md](docs/hugo.md).
- [`skills/add-realm/`](skills/add-realm/SKILL.md): an agent skill that walks an AI coding
  agent through adding the SDK to an existing site.

## Files

```
src/fediweb-realm.js   the script tag: reads its data-* attributes, connects, defines the elements
src/connect.js         connect(): one realm connection per page (arrive, interact, presence, watch)
src/elements.js        <realm-here>, <realm-signin>, <realm-guestbook>
src/guestbook.js       mountGuestbook(), the guestbook without a custom element
src/group.js           Group: persistent shared data of the realm (notes, data by key, live)
src/room.js            Room: a live room of a site (who else is here, their shared state, messages)
src/recently-here.js   <recently-here>
src/realm.js           RealmTransport and the activity builder: the wire protocol
events.schema.json     JSON Schema of every event between browser and realm
```

Plain ES modules that run in any browser from the last few years.

`events.schema.json` is the contract with the realm server: a change there is a change of the
protocol.

## Development

```sh
npm install     # dev only: a JSON Schema validator for the tests
npm test        # unit tests (node --test)
```

The browser test drives `examples/static-site` with Playwright against a running realm and a
fake Mastodon server it starts itself:

```sh
REALM_SIGNIN_INSECURE=1 REALM_CONFIG=fediweb-realm-sdk/examples/realm.config.json realmd &
python3 -m http.server 8123 &          # in the folder that holds fediweb-realm-sdk
node fediweb-realm-sdk/test/browser/static-site.mjs
```

## Status

The SDK runs a few demo sites, and the wire protocol in `events.schema.json` may still change.
Group following was tested with GoToSocial 0.22.3 on 4 December 2026.

## License

Apache License 2.0, see [LICENSE](LICENSE). Copyright 2026 the fediweb authors.
