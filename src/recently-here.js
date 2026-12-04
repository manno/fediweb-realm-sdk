// <recently-here realm="https://meadow.example" limit="8"></recently-here>
// Without realm: the realm of the page's connect() (or the fediweb-realm.js script tag), else
// this page's own origin.
// Shows arrivals and portal traversals in this realm and its peers, live via SSE.
// Theme with CSS custom properties: --rh-bg, --rh-fg, --rh-muted, --rh-accent, --rh-radius, --rh-font.
import { connecting, connection } from './connect.js';

const ICONS = { Arrive: '🚶', Travel: '🌀' };

function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export class RecentlyHere extends HTMLElement {
  static observedAttributes = ['realm', 'limit'];
  #items = []; #es = null; #timer = null; #auto = null;

  async connectedCallback() {
    if (!this.hasAttribute('realm') && connecting()) {
      this.#auto = (await connection()).realm;
      if (!this.isConnected) return;
    }
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `<style>
      :host { display:block; font: 14px/1.4 var(--rh-font, system-ui, sans-serif); color: var(--rh-fg, #1d1d1f);
        background: var(--rh-bg, #fff); border-radius: var(--rh-radius, 12px); padding: 12px 14px; box-shadow: 0 1px 3px #0002; }
      h2 { font-size: 13px; margin: 0 0 8px; text-transform: uppercase; letter-spacing: .06em; color: var(--rh-muted, #6b6b70); }
      ul { list-style: none; margin: 0; padding: 0; }
      li { display: grid; grid-template-columns: 22px 1fr; gap: 2px 6px; padding: 6px 0; border-top: 1px solid #0001; }
      li:first-child { border-top: 0; }
      li.new { animation: pop .8s ease-out; }
      @keyframes pop { from { background: color-mix(in srgb, var(--rh-accent, #4a6cf7) 18%, transparent); } }
      .meta { grid-column: 2; font-size: 12px; color: var(--rh-muted, #6b6b70); }
      .badge { display:inline-block; padding: 0 6px; border-radius: 999px; font-size: 11px; color: #fff; background: var(--rh-accent, #4a6cf7); }
      .empty { color: var(--rh-muted, #6b6b70); font-style: italic; }
    </style><h2 part="title">Recently here</h2><ul part="list"></ul>`;
    this.#connect();
    this.#timer = setInterval(() => this.#render(), 30000);
  }
  disconnectedCallback() { this.#es?.close(); clearInterval(this.#timer); }
  attributeChangedCallback() { if (this.shadowRoot) this.#connect(); }

  get realm() { return (this.getAttribute('realm') || this.#auto || location.origin).replace(/\/$/, ''); }
  get limit() { return +this.getAttribute('limit') || 8; }

  async #connect() {
    this.#es?.close();
    this.#items = [];
    // Subscribe first, then load history, so nothing published in between is missed.
    this.#es = new EventSource(`${this.realm}/api/recent/stream`);
    this.#es.onmessage = (ev) => {
      const item = JSON.parse(ev.data);
      if (this.#merge([item])) {
        this.#render(item.activity.id);
        this.dispatchEvent(new CustomEvent('recently-here:item', { detail: item, bubbles: true }));
      }
    };
    try {
      const r = await fetch(`${this.realm}/api/recent?limit=${this.limit}`);
      this.#merge((await r.json()).items);
    } catch { /* offline realm: keep whatever the stream brings */ }
    this.#render();
  }

  #merge(items) {
    const fresh = items.filter((i) => !this.#items.some((x) => x.activity.id === i.activity.id));
    this.#items = [...fresh, ...this.#items]
      .sort((a, b) => Date.parse(b.activity.published) - Date.parse(a.activity.published))
      .slice(0, this.limit);
    return fresh.length > 0;
  }

  #render(newId) {
    const ul = this.shadowRoot.querySelector('ul');
    ul.replaceChildren();
    if (!this.#items.length) { ul.innerHTML = '<li class="empty"><span></span>Nobody yet. Be the first!</li>'; return; }
    for (const { activity: a, source, sourceName } of this.#items) {
      const li = document.createElement('li');
      if (a.id === newId) li.className = 'new';
      const icon = document.createElement('span'); icon.textContent = ICONS[a.type] || '•';
      const text = document.createElement('span'); text.textContent = a.summary || `${a.type}`;
      const meta = document.createElement('span'); meta.className = 'meta';
      meta.textContent = ago(a.published) + ' ';
      if (source === 'peer') { const b = document.createElement('span'); b.className = 'badge'; b.textContent = `via ${sourceName || 'peer'}`; meta.append(b); }
      li.append(icon, text, meta);
      ul.append(li);
    }
  }
}
customElements.get('recently-here') || customElements.define('recently-here', RecentlyHere);
