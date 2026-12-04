# Adding the realm to a Hugo site

This guide adds "who's here", fediverse sign-in and, optionally, a guestbook to a Hugo site. It
takes about fifteen minutes and needs no change to how the site is built or hosted. The files it uses are
in [`examples/hugo/`](../examples/hugo/).

You'll need from whoever runs the realm: the realm's URL, and your site's id in it. They add
your site to the realm's config with the address it is served from:

```json
{ "id": "my-site", "name": "My site", "origins": ["https://my-site.example"], "url": "https://my-site.example/" }
```

For local testing, ask them to add `http://localhost:1313` (Hugo's dev server) to `origins` too.

## 1. Copy the SDK into `static/`

```sh
mkdir -p static/fediweb-realm-sdk
cp -r path/to/fediweb-realm-sdk/src static/fediweb-realm-sdk/
```

Hugo copies `static/` as is, so the SDK is served from your own domain at
`/fediweb-realm-sdk/src/fediweb-realm.js`. Update it by copying again.

## 2. Configure it

In `hugo.toml`:

```toml
[params.fediweb]
  realm = "https://realm.example.org"
  site  = "my-site"
```

## 3. Load it on every page

Copy `examples/hugo/layouts/partials/fediweb.html` to `layouts/partials/`, then add one line to
the `<head>` of `layouts/_default/baseof.html` (or your theme's head partial):

```go-html-template
{{ partial "fediweb.html" . }}
```

The partial renders the script tag from `[params.fediweb]` and nothing at all without it, so
you can switch the realm off by removing the config block.

By default the page connects quietly: each reader gets a pseudonym and is counted, but nothing
public is said about which page they read. To make visits public ("Velvet Finch arrived at
*Example blog*", in the realm's live feed, its outbox and the realms it federates with),
add `announce = true` to `[params.fediweb]`. `<recently-here>` and `<realm-here scope="page">`
only have something to show with it.

## 4. Show who's here

In a layout, for example the header partial, put the element where the badge should sit:

```html
<realm-here one="{n} reader here" many="{n} readers here"></realm-here>
<realm-signin></realm-signin>
```

`<realm-here>` counts visitors of the whole site who were active in the last five minutes,
including the one looking at it, whether your pages announce visits or not. `scope="page"`
counts only readers of this page, and needs `announce = true`, because only an announced visit
tells the realm which page someone is on.

### Drawing them yourself

The badge sets `data-count` on itself and fires `realm-here:change`, so the count can drive any
art of your own, for example lit windows or a crowd in a doorway:

```html
<script type="module">
  document.querySelector('realm-here').addEventListener('realm-here:change', e => {
    document.body.dataset.busy = e.detail.count > 3 ? 'yes' : 'no';
  });
</script>
```

`examples/static-site/` draws its readers as little walking figures with CSS keyframes only,
driven by the same count.

## 5. Optional: a guestbook

Hugo doesn't pass raw HTML through Markdown by default, so use a shortcode. Copy
`examples/hugo/layouts/shortcodes/realm-guestbook.html` to `layouts/shortcodes/`, then in any
content file, for example `content/guestbook.md`:

```markdown
---
title: Guestbook
---
Say hello! Sign in with your Mastodon (or other fediverse) account to write.

{{< realm-guestbook >}}
```

Anyone can read it; visitors who sign in can write. The entries live in a group of the realm,
`<your site id>-guestbook`, which the realm's operator adds to its config:

```json
"groups": [{ "id": "my-site-guestbook", "name": "Guestbook", "sites": ["my-site"], "limits": { "perPersonDay": 5 } }]
```

A site can have several books in one group: `{{< realm-guestbook context="tower" >}}`.
Fediverse users can follow the group as `@my_site_guestbook@<realm host>` and get new entries in
their timeline.

The other shortcodes work the same way: `{{< realm-here >}}` and `{{< recently-here limit="6" >}}`.

## 6. Optional: report what visitors do

If your site has something to play with, a bell, a lamp, a hidden door, you can make it public
in the realm, under the visitor's pseudonym:

```html
<script type="module">
  const realm = await window.fediweb.connection();
  document.querySelector('#bell').addEventListener('click', () =>
    realm.interact({ id: 'bell', name: 'Bell', verb: 'ring' }));
</script>
```

Other sites of the realm can then react, live:
`realm.watch({ site: 'my-site', object: 'bell' }, item => …)`.

## Styling

Everything renders in your page's light DOM with your fonts and colours. Style the classes
listed in the [README](../README.md#4-make-it-yours); `<recently-here>` takes CSS variables
(`--rh-bg`, `--rh-fg`, `--rh-muted`, `--rh-accent`, `--rh-radius`, `--rh-font`).

## Checking it works

Run `hugo server`, open the site and look at the browser console. Nothing from `realm:` means
the realm accepted the page and your pseudonym shows in `<realm-signin>`. A warning with
`403 origin not registered for this site` means the realm's config doesn't list the address you
opened the page from.
