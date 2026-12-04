// A guestbook on a realm group, on top of RealmTransport (or a connect() connection's
// transport): anyone reads, visitors signed in with a fediverse account write. Sign-in happens
// right here (Mastodon-style servers send you to your server and back; others get a code to
// send as a direct message). New entries show up live.
//
//   import { mountGuestbook } from '…/fediweb-realm-sdk/src/guestbook.js';
//   mountGuestbook(document.querySelector('#register'), transport, { group: 'hill-guestbook', context: 'inn' });
//
// The group must be in the realm's config (a group of kind Note that this site may use).
// Without group, it is the site's group "<site>-guestbook"; book is the old name of context.
//
// Plain DOM, no framework. Styles are minimal and inherit colours; theme with the .fw-gb-*
// classes. Entries are text only and are always set with textContent.

const STYLE = `
.fw-gb { display: grid; gap: .6em; font: inherit; }
.fw-gb form { display: flex; gap: .4em; flex-wrap: wrap; align-items: flex-start; margin: 0; }
.fw-gb input, .fw-gb textarea { font: inherit; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 4px; padding: .3em .5em; opacity: .9; }
.fw-gb input { flex: 1 1 12em; min-width: 0; }
.fw-gb textarea { flex: 1 1 100%; min-height: 3.5em; resize: vertical; }
.fw-gb button { font: inherit; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 4px; padding: .25em .7em; cursor: pointer; }
.fw-gb button.fw-gb-link { border: 0; padding: 0; text-decoration: underline; opacity: .75; }
.fw-gb-note { margin: 0; opacity: .75; font-size: .9em; }
.fw-gb-err { margin: 0; color: #e05a4f; font-size: .9em; }
.fw-gb-me { display: flex; align-items: center; gap: .5em; flex-wrap: wrap; font-size: .9em; }
.fw-gb-avatar { width: 1.6em; height: 1.6em; border-radius: 4px; object-fit: cover; flex: none; }
.fw-gb-code { font-family: ui-monospace, monospace; user-select: all; padding: .15em .4em; border: 1px dashed currentColor; border-radius: 4px; }
.fw-gb-list { list-style: none; margin: 0; padding: 0; display: grid; gap: .6em; }
.fw-gb-entry { display: grid; grid-template-columns: auto 1fr; gap: .1em .5em; }
.fw-gb-entry .fw-gb-avatar { grid-row: span 2; }
.fw-gb-by { font-size: .85em; opacity: .8; display: flex; gap: .5em; flex-wrap: wrap; align-items: baseline; }
.fw-gb-by a { color: inherit; }
.fw-gb-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
`;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.filter(k => k !== null && k !== undefined));
  return e;
}

function avatar(url) {
  if (!url || !/^https?:/.test(url)) return null;
  const img = el('img', { class: 'fw-gb-avatar', src: url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
  return img;
}

const when = iso => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Mounts a guestbook into el. Options: group (the realm group's id, default "<site>-guestbook"),
 * context (e.g. "inn", default "main"; book is its old name), placeholder, empty (text when
 * there are no entries), limit. Returns {refresh(), destroy()}.
 */
export function mountGuestbook(el0, transport, { group, context, book, placeholder = 'Leave a note…', empty = 'Nobody has written here yet.', limit = 30 } = {}) {
  if (!document.getElementById('fw-gb-style')) document.head.append(el('style', { id: 'fw-gb-style' }, STYLE));
  context ??= book ?? 'main';
  const g = transport.group ? transport.group(group || `${transport.siteId}-guestbook`) : null;
  const gb = g && {
    list: n => g.list({ context, limit: n }),
    add: content => g.add({ content, context }),
    remove: id => g.remove(id),
  };
  const me = el('div', { class: 'fw-gb-area' });
  const show = (...kids) => me.replaceChildren(...kids.filter(Boolean));
  const list = el('ol', { class: 'fw-gb-list', 'aria-live': 'polite' });
  const root = el('div', { class: 'fw-gb' }, me, list);
  el0.replaceChildren(root);
  let waiting = null; // a pending code sign-in
  let entries = [];

  const err = text => el('p', { class: 'fw-gb-err', role: 'alert' }, text);

  function renderMe(message) {
    const p = transport.profile;
    if (!gb) { show(el('p', { class: 'fw-gb-note' }, 'No realm connected: the guestbook is offline.')); return; }
    if (p) {
      const text = el('textarea', { name: 'text', maxlength: 500, placeholder, 'aria-label': 'Your entry' });
      const form = el('form', {
        onsubmit: async e => {
          e.preventDefault();
          const value = text.value.trim();
          if (!value) return;
          form.querySelector('button').disabled = true;
          try { add(await gb.add(value)); text.value = ''; renderMe(); } catch (x) { renderMe(x.message); }
        },
      }, text, el('button', { type: 'submit' }, 'Sign'));
      show(
        el('div', { class: 'fw-gb-me' }, avatar(p.avatar), el('span', {}, `Writing as ${p.name || p.handle}`),
          el('button', { type: 'button', class: 'fw-gb-link', onclick: async () => { await transport.signOut(); renderMe(); renderList(); } }, 'sign out')),
        form, el('p', { class: 'fw-gb-note' }, 'Entries are public, with your name and avatar.'),
        message ? err(message) : null);
      return;
    }
    if (waiting) {
      show(
        el('p', { class: 'fw-gb-note' }, `Send this as a direct message from ${waiting.handle}:`),
        el('p', {}, el('span', { class: 'fw-gb-code' }, waiting.message)),
        el('p', { class: 'fw-gb-note' }, 'This page signs you in as soon as it arrives. ',
          el('button', { type: 'button', class: 'fw-gb-link', onclick: () => { waiting.cancel(); waiting = null; renderMe(); } }, 'cancel')),
        message ? err(message) : null);
      return;
    }
    const handle = el('input', { name: 'handle', placeholder: 'you@your.server', autocomplete: 'username', spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Your fediverse handle' });
    const form = el('form', {
      onsubmit: async e => {
        e.preventDefault();
        const h = handle.value.trim().replace(/^@/, '');
        if (!h) return;
        form.querySelector('button').disabled = true;
        try {
          const r = await transport.signIn(h);
          if (r?.method === 'code') {
            waiting = { ...r, handle: h };
            renderMe();
            r.done.then(() => { waiting = null; renderMe(); renderList(); }, x => { waiting = null; renderMe(x.message); });
          }
        } catch (x) { renderMe(x.message); }
      },
    }, handle, el('button', { type: 'submit' }, 'Sign in'));
    show(el('p', { class: 'fw-gb-note' }, 'Sign in with your fediverse account (Mastodon, Pixelfed, Lemmy, …) to write.'), form,
      message ? err(message) : null);
  }

  function renderList() {
    if (!entries.length) { list.replaceChildren(el('li', { class: 'fw-gb-note' }, empty)); return; }
    const mine = transport.profile?.handle;
    list.replaceChildren(...entries.map(e => {
      const name = e.author.url ? el('a', { href: e.author.url, rel: 'nofollow ugc noopener', target: '_blank' }, e.author.name) : el('b', {}, e.author.name);
      const by = el('div', { class: 'fw-gb-by' }, name, el('span', {}, e.author.handle), el('time', { datetime: e.published }, when(e.published)));
      if (mine && mine === e.author.handle) {
        by.append(el('button', { type: 'button', class: 'fw-gb-link', onclick: async () => { try { await gb.remove(e.id); drop(e.id); } catch (x) { renderMe(x.message); } } }, 'remove'));
      }
      return el('li', { class: 'fw-gb-entry' }, avatar(e.author.avatar) ?? el('span', { class: 'fw-gb-avatar', 'aria-hidden': 'true' }), by, el('p', { class: 'fw-gb-text' }, e.content));
    }));
  }

  async function refresh() {
    if (!gb) return renderList();
    try { entries = await gb.list(limit); } catch { /* keep what we have */ }
    renderList();
  }
  function add(item) {
    entries = [item, ...entries.filter(e => e.id !== item.id)].slice(0, limit);
    renderList();
  }
  function drop(id) {
    entries = entries.filter(e => e.id !== id);
    renderList();
  }

  const off = transport.onProfile ? transport.onProfile(() => { renderMe(); renderList(); }) : () => {};
  const stop = g ? g.watch(ev => {
    if (ev.type === 'item' && ev.item.type === 'Note') add(ev.item);
    else if (ev.type === 'remove') drop(ev.id);
    else if (ev.type === 'reconnect') refresh();
  }, { context }) : () => {};
  const poll = setInterval(refresh, 120_000); // in case the live stream is blocked
  renderMe(transport.signInError || undefined);
  if (transport.me) transport.me().then(() => { renderMe(transport.signInError || undefined); renderList(); }, () => {});
  refresh();
  return { refresh, destroy() { clearInterval(poll); stop(); off(); waiting?.cancel(); el0.replaceChildren(); } };
}
