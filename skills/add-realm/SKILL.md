---
name: add-realm
description: Add the fediweb realm SDK to an existing website (plain HTML, Hugo, Jekyll, Eleventy or any static site) for live reader counts, fediverse sign-in, guestbooks and shared interactions. Use when a site owner asks to connect their site to a fediweb realm.
---

# Add a site to a fediweb realm

The realm SDK gives a static website a social layer through a realm server: who is reading now,
pseudonyms, optional fediverse sign-in, guestbooks and live interactions. It is plain ES
modules with no build step and no dependencies. The site keeps its generator and hosting; the
work is one script tag, a few custom elements and an entry in the realm's config.

The reference is the SDK's [README](../../README.md). Hugo sites also have
[docs/hugo.md](../../docs/hugo.md) and the partial and shortcodes in
[examples/hugo/](../../examples/hugo/). [examples/static-site/](../../examples/static-site/)
is a complete plain-HTML page.

## Before editing

Find out from the site owner, or from the repository if it already says:

- the realm's URL, for example `https://realm.example.org`;
- the site's id in that realm, a short lower-case name such as `my-site`;
- the origins the site is served from, including the local dev server
  (`http://localhost:1313` for Hugo);
- whether page visits should be announced publicly (see below);
- whether the site wants a guestbook.

Then look at the site: its generator, the base layout or shared `<head>` that every page uses,
the folder copied verbatim into the output (`static/` in Hugo, the root or a passthrough folder
elsewhere), and any Content-Security-Policy.

## Ask the realm operator

The realm rejects visitors of sites missing from its config, with `403 origin not registered
for this site`. The site owner cannot change that; the realm's operator edits the config. Write
the request for the owner to send, filled in:

```json
{ "id": "my-site", "name": "My site", "origins": ["https://my-site.example", "http://localhost:1313"], "url": "https://my-site.example/" }
```

A guestbook also needs a group, named after the site id plus `-guestbook`:

```json
{ "id": "my-site-guestbook", "name": "Guestbook", "sites": ["my-site"], "limits": { "perPersonDay": 5 } }
```

Any other shared data (scores, votes, a lamp's state) needs its own group in the same list.
The SDK cannot create groups.

## Steps

1. Copy the SDK's `src/` folder into the site's static files, so it is served from the site's
   own domain at `/fediweb-realm-sdk/src/`. Serving the files from the site keeps third-party
   JavaScript off its pages. For Hugo:
   `mkdir -p static/fediweb-realm-sdk && cp -r <sdk>/src static/fediweb-realm-sdk/`.
2. Add the script tag once, to the shared `<head>`:

   ```html
   <script type="module" src="/fediweb-realm-sdk/src/fediweb-realm.js"
           data-realm="https://realm.example.org" data-site="my-site"></script>
   ```

   In Hugo, copy `examples/hugo/layouts/partials/fediweb.html`, include it with
   `{{ partial "fediweb.html" . }}` and put the values under `[params.fediweb]` in
   `hugo.toml`. In other generators, put the realm URL and site id in the site config rather
   than hard-coding them in every template.
3. Place the elements the owner asked for, in layouts or pages:

   ```html
   <realm-here></realm-here>                  <!-- readers on the site now -->
   <realm-signin></realm-signin>              <!-- pseudonym, sign-in button -->
   <realm-guestbook></realm-guestbook>        <!-- needs the -guestbook group -->
   <recently-here limit="6"></recently-here>  <!-- live feed; needs announced visits -->
   ```

   Markdown renderers often strip raw HTML; use a shortcode or include instead (Hugo:
   `examples/hugo/layouts/shortcodes/`).
4. Style the elements with the site's own CSS. They render into the light DOM with plain
   classes (`.fw-here-text`, `.fw-si-name`, `.fw-gb-entry`, …); `<recently-here>` uses the
   CSS variables `--rh-bg`, `--rh-fg`, `--rh-muted`, `--rh-accent`, `--rh-radius` and
   `--rh-font`. The full class list is in the README.
5. If the site sends a Content-Security-Policy, add the realm's origin to `connect-src`.

## Announcing is the owner's choice

The script tag alone connects quietly: each reader gets a pseudonym and is counted, and nothing
is published. `data-announce="visit"` (Hugo: `announce = true`) publishes each page view, with
the page path and title, in the realm's live feed, its ActivityPub outbox and the realms it
federates with. `<recently-here>` and `<realm-here scope="page">` show nothing useful without
it. Ask the owner before turning it on; do not enable it as a default.

`realm.interact()` calls are public in the same way. Add them only for things the owner wants
seen, such as a bell or a lamp, and report outcomes, not keystrokes or scores in progress.

## What is shared, and with whom

Tell the owner this before they publish; the README's table "What is shared, and with whom" has
the detail.

- The realm and its operator see each connected browser, its pseudonym, its IP address and,
  after sign-in, the fediverse account.
- Announcements and interactions are public and leave the realm through federation.
- Live room state (`realm.room()`) goes to the other readers on the site and the realm, is
  kept in memory only and is not federated.
- Group items are written only by signed-in visitors under their fediverse name. A public
  group's notes are posted to its fediverse followers.
- The SDK sets no cookies. The session lives in `sessionStorage`; a sign-in stays in
  `localStorage` until the visitor signs out.

A privacy page on the site should name the realm and its operator.

## Check it works

Serve the site locally, with its origin listed in the realm config, and open a page.

- The pseudonym appears in `<realm-signin>` and no `realm:` warning shows in the console.
- `403 origin not registered for this site`: the realm config lacks this origin or site id.
- `?realm=http://localhost:8081` in the address points the page at a local realm;
  `?realm=none` turns the realm off.
- A second browser window raises the `<realm-here>` count.

A local realm for testing is `realmd` from fediweb-realm-server, started with a config such as
[examples/realm.config.json](../../examples/realm.config.json) and
`REALM_SIGNIN_INSECURE=1` for sign-in against a local fediverse server.

## Report back

Tell the owner which files changed, the config entry to send to the realm operator, whether
visits are announced, and what remains for them: the operator's config change and a deploy.
