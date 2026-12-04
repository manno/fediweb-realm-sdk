// Custom elements for a page connected with connect() (or the fediweb-realm.js script tag):
//
//   <realm-here></realm-here>                 "3 visitors here", live
//   <realm-signin></realm-signin>             "You are Velvet Finch · Sign in", then avatar + name
//   <realm-guestbook book="main"></realm-guestbook>
//
// They render into the light DOM with plain class names (.fw-here-*, .fw-si-*, .fw-gb-*), inherit
// font and colour from the page, and carry only the few styles they need to work, so a site's
// own CSS decides how they look. Everything a visitor wrote is set with textContent.
import { connection, placeKey } from './connect.js';
import { mountGuestbook } from './guestbook.js';

const STYLE = `
realm-here { display: inline-flex; align-items: center; gap: .4em; }
realm-here .fw-here-dot { width: .55em; height: .55em; border-radius: 50%; background: currentColor; opacity: .35; flex: none; }
realm-here[data-count]:not([data-count="0"]) .fw-here-dot { background: #3fbf6f; opacity: 1; }
realm-signin { display: inline-flex; align-items: center; gap: .5em; flex-wrap: wrap; }
realm-signin form { display: inline-flex; gap: .3em; margin: 0; }
realm-signin input { font: inherit; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 4px; padding: .15em .4em; min-width: 0; width: 13em; }
realm-signin button { font: inherit; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 4px; padding: .1em .6em; cursor: pointer; }
realm-signin button.fw-si-link { border: 0; padding: 0; text-decoration: underline; opacity: .75; }
realm-signin .fw-si-avatar { width: 1.5em; height: 1.5em; border-radius: 4px; object-fit: cover; }
realm-signin .fw-si-code { font-family: ui-monospace, monospace; user-select: all; padding: .1em .4em; border: 1px dashed currentColor; border-radius: 4px; }
realm-signin .fw-si-err { color: #e05a4f; }
`;

function style() {
  if (document.getElementById('fw-el-style')) return;
  const s = document.createElement('style');
  s.id = 'fw-el-style';
  s.textContent = STYLE;
  document.head.prepend(s); // first, so the page's own CSS wins
}

// Built-in wording in English and German, picked by the nearest lang attribute (<html lang="de">).
// Attributes on the elements (one, many, placeholder, ...) still win.
const STRINGS = {
  en: { one: '{n} visitor here', many: '{n} visitors here', offline: 'offline', youAre: 'You are ', visitor: 'a visitor',
    signIn: 'Sign in', signOut: 'sign out', cancel: 'cancel', go: 'Go', handle: 'Your fediverse handle',
    sendDm: h => `Send this as a direct message from ${h}: `, at: (c, p) => `${c} at ${p}` },
  de: { one: '{n} Gast hier', many: '{n} Gäste hier', offline: 'offline', youAre: 'Du bist ', visitor: 'ein Gast',
    signIn: 'Anmelden', signOut: 'abmelden', cancel: 'abbrechen', go: 'Los', handle: 'Dein Fediverse-Konto',
    sendDm: h => `Schick das als Direktnachricht von ${h}: `, at: (c, p) => `${c} auf ${p}` },
};
export function strings(el) {
  const lang = (el.closest('[lang]')?.getAttribute('lang') || 'en').slice(0, 2).toLowerCase();
  return STRINGS[lang] ?? STRINGS.en;
}

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return e;
}

/**
 * <realm-here scope="site" one="{n} visitor here" many="{n} visitors here" none="Nobody else here">
 * scope: site (default, everyone connected to this site), realm (all its sites) or page (this
 * page only; counts only visitors whose page announced itself, see connect({announce})).
 * detail.visitors lists the announced visitors only; the count includes quiet ones.
 * Sets data-count on itself and fires realm-here:change ({detail: {count, visitors}}).
 */
export class RealmHere extends HTMLElement {
  #timer = null; #stop = null; #conn = null;

  async connectedCallback() {
    style();
    this.setAttribute('role', 'status');
    if (!this.childElementCount) this.append(h('span', { class: 'fw-here-dot', 'aria-hidden': 'true' }), h('span', { class: 'fw-here-text' }, '…'));
    this.#conn = await connection();
    if (!this.isConnected) return;
    if (!this.#conn.realm) { this.#text(strings(this).offline); return; }
    await this.#conn.ready; // count this visitor too
    if (!this.isConnected) return;
    this.#refresh();
    this.#timer = setInterval(() => this.#refresh(), 20_000);
    // Someone arrived anywhere in the realm: look again soon.
    let soon = null;
    this.#stop = this.#conn.watch({ type: ['Arrive', 'Travel'] }, () => {
      clearTimeout(soon);
      soon = setTimeout(() => this.#refresh(), 500);
    }, { replay: false });
  }

  disconnectedCallback() { clearInterval(this.#timer); this.#stop?.(); }

  #text(t) { this.querySelector('.fw-here-text')?.replaceChildren(t); }

  async #refresh() {
    const conn = this.#conn;
    const scope = this.getAttribute('scope') || 'site';
    let visitors, n;
    try {
      visitors = await conn.presence({ site: scope === 'realm' ? undefined : conn.site });
      if (scope === 'page') {
        const here = placeKey();
        visitors = visitors.filter(v => v.place.key === here);
        n = visitors.length;
      } else {
        n = await conn.connected({ site: scope === 'realm' ? null : conn.site });
      }
    } catch { return; }
    const t = strings(this);
    const tpl = n === 0 && this.hasAttribute('none') ? this.getAttribute('none')
      : n === 1 ? (this.getAttribute('one') ?? t.one) : (this.getAttribute('many') ?? t.many);
    this.#text(tpl.replace('{n}', n));
    this.dataset.count = n;
    const places = {};
    for (const v of visitors) places[v.place.name || v.place.id] = (places[v.place.name || v.place.id] ?? 0) + 1;
    this.title = Object.entries(places).map(([p, c]) => t.at(c, p)).join('\n');
    this.dispatchEvent(new CustomEvent('realm-here:change', { detail: { count: n, visitors }, bubbles: true }));
  }
}

/**
 * <realm-signin placeholder="you@your.server"> shows the visitor's pseudonym and a sign-in
 * button; signed in, their avatar, name and a sign-out link. Mastodon-style servers send the
 * visitor there and back; others get a code to send as a direct message.
 */
export class RealmSignin extends HTMLElement {
  #conn = null; #open = false; #waiting = null; #off = null;

  async connectedCallback() {
    style();
    this.setAttribute('aria-live', 'polite');
    this.#conn = await connection();
    if (!this.isConnected) return;
    if (!this.#conn.realm) { this.replaceChildren(); return; }
    this.#off = this.#conn.onProfile(() => this.#render());
    this.#render(this.#conn.transport.signInError);
    await this.#conn.me().catch(() => {});
    this.#render(this.#conn.transport.signInError);
  }

  disconnectedCallback() { this.#off?.(); this.#waiting?.cancel(); }

  #render(error) {
    const conn = this.#conn;
    const t = strings(this);
    const p = conn.profile;
    const err = error ? h('span', { class: 'fw-si-err', role: 'alert' }, error) : null;
    if (p) {
      const img = p.avatar && /^https?:/.test(p.avatar)
        ? h('img', { class: 'fw-si-avatar', src: p.avatar, alt: '', referrerpolicy: 'no-referrer' }) : null;
      const name = p.url ? h('a', { class: 'fw-si-name', href: p.url, rel: 'noopener', target: '_blank' }, p.name || p.handle) : h('b', { class: 'fw-si-name' }, p.name || p.handle);
      this.replaceChildren(...[img, name,
        h('button', { type: 'button', class: 'fw-si-link', onclick: async () => { await conn.signOut(); this.#render(); } }, t.signOut), err].filter(Boolean));
      return;
    }
    const who = h('span', { class: 'fw-si-who' }, t.youAre, h('b', {}, conn.nick ?? t.visitor));
    if (this.#waiting) {
      const w = this.#waiting;
      this.replaceChildren(who, h('span', { class: 'fw-si-note' }, t.sendDm(w.handle)),
        h('span', { class: 'fw-si-code' }, w.message),
        h('button', { type: 'button', class: 'fw-si-link', onclick: () => { w.cancel(); this.#waiting = null; this.#render(); } }, t.cancel), err);
      return;
    }
    if (!this.#open) {
      this.replaceChildren(...[who, h('button', { type: 'button', class: 'fw-si-open', onclick: () => { this.#open = true; this.#render(); this.querySelector('input')?.focus(); } }, t.signIn), err].filter(Boolean));
      return;
    }
    const input = h('input', { name: 'handle', placeholder: this.getAttribute('placeholder') || 'you@your.server', autocomplete: 'username', spellcheck: 'false', autocapitalize: 'off', 'aria-label': t.handle });
    const form = h('form', {
      onsubmit: async e => {
        e.preventDefault();
        const handle = input.value.trim().replace(/^@/, '');
        if (!handle) return;
        form.querySelector('button').disabled = true;
        try {
          const r = await conn.signIn(handle);
          if (r?.method === 'code') {
            this.#waiting = { ...r, handle };
            this.#render();
            r.done.then(() => { this.#waiting = null; this.#open = false; this.#render(); },
              x => { this.#waiting = null; this.#render(x.message); });
          }
        } catch (x) { this.#render(x.message); }
      },
    }, input, h('button', { type: 'submit' }, t.go));
    this.replaceChildren(...[who, form, h('button', { type: 'button', class: 'fw-si-link', onclick: () => { this.#open = false; this.#render(); } }, t.cancel), err].filter(Boolean));
  }
}

/**
 * <realm-guestbook group="hill-guestbook" context="main" placeholder="…" empty="…" limit="30">:
 * anyone reads, visitors signed in with a fediverse account write (see guestbook.js for the
 * classes to style). group defaults to "<site>-guestbook"; book is the old name of context.
 */
export class RealmGuestbook extends HTMLElement {
  #gb = null;
  async connectedCallback() {
    const conn = await connection();
    if (!this.isConnected || this.#gb) return;
    const opt = k => this.getAttribute(k) ?? undefined;
    this.#gb = mountGuestbook(this, conn.transport, {
      group: opt('group'), context: opt('context') ?? opt('book') ?? 'main', placeholder: opt('placeholder'), empty: opt('empty'), limit: +opt('limit') || undefined,
    });
  }
  disconnectedCallback() { this.#gb?.destroy(); this.#gb = null; }
}

for (const [name, cls] of [['realm-here', RealmHere], ['realm-signin', RealmSignin], ['realm-guestbook', RealmGuestbook]]) {
  if (!customElements.get(name)) customElements.define(name, cls);
}
