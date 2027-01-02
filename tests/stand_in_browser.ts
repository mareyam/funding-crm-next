/* eslint-disable @typescript-eslint/no-explicit-any */
// A small stand-in browser for tests that let React draw a real page and run the real crm-engine.js (as in show_newest.test.ts; a box without a type is a text box).
type Row = Record<string, any>;
const text = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_m, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" } as Row)[k]);
const attr = (s: string, k: string) => { const m = s.match(new RegExp(`\\b${k}="([^"]*)"`)); return m ? text(m[1]) : undefined; };
/** What the boxes of a form written as HTML show when it opens. */
function boxes(html: string): Row {
  const out: Row = {};
  for (const m of html.matchAll(/<input ([^>]*)>|<select ([^>]*)>(.*?)<\/select>|<textarea ([^>]*)>([\s\S]*?)<\/textarea>/g)) {
    if (m[1]) out[attr(m[1], 'name')!] = attr(m[1], 'value') ?? '';
    else if (m[2]) { const o = [...m[3].matchAll(/<option ([^>]*)>/g)].map((x) => x[1]); out[attr(m[2], 'name')!] = attr(o.find((x) => / selected/.test(x)) ?? o[0] ?? '', 'value') ?? ''; } else out[attr(m[4], 'name')!] = text(m[5]);
  }
  return out;
}
export function browser() {
  const window: any = {}; let doc: any;
  class Target {
    on: [string, any, boolean][] = [];
    addEventListener(t: string, f: any, o?: any) { this.on.push([t, f, !!(o?.capture ?? o)]); }
    removeEventListener(t: string, f: any, o?: any) { this.on = this.on.filter((x) => !(x[0] === t && x[1] === f && x[2] === !!(o?.capture ?? o))); }
  }
  const camel = (k: string) => k.slice(5).replace(/-(\w)/g, (_m, c) => c.toUpperCase());
  class El extends Target {
    nodeType: number; nodeName: string; tagName: string; kids: El[] = []; parentNode: any = null; attrs: Row = {}; data = ''; namespaceURI = 'http://www.w3.org/1999/xhtml'; typed: string | null = null; picked = false; defaultSelected = false; style: any; selectionStart = 0; selectionEnd = 0;
    constructor(type: number, name: string) { super(); this.nodeType = type; this.nodeName = this.tagName = type === 1 ? name.toUpperCase() : name; this.style = { setProperty(k: string, v: string) { this[k] = v; } }; }
    get ownerDocument() { return doc; } get childNodes(): El[] { return this.kids; } get firstChild(): El | null { return this.kids[0] ?? null; } get lastChild(): El | null { return this.kids.at(-1) ?? null; } get parentElement() { return this.parentNode; }
    get nextSibling() { const k = this.parentNode?.kids; return k?.[k.indexOf(this) + 1] ?? null; } get previousSibling() { const k = this.parentNode?.kids; return k?.[k.indexOf(this) - 1] ?? null; }
    get nodeValue() { return this.nodeType === 1 ? null : this.data; } set nodeValue(v: any) { this.data = String(v); }
    get textContent(): string { return this.nodeType === 1 ? this.kids.map((k) => k.textContent).join('') : this.nodeType === 3 ? this.data : ''; }
    set textContent(v: string) { if (this.nodeType !== 1) { this.data = v; return; } for (const k of [...this.kids]) this.removeChild(k); if (v) { const t = new El(3, '#text'); t.data = String(v); this.appendChild(t); } }
    removeChild(k: El) { if (k.contains(doc.activeElement)) doc.activeElement = doc.body; this.kids.splice(this.kids.indexOf(k), 1); k.parentNode = null; return k; }
    appendChild(k: El) { return this.insertBefore(k, null); }
    insertBefore(k: El, at: El | null) { const focused = doc.activeElement; k.parentNode?.removeChild(k); if (at) this.kids.splice(this.kids.indexOf(at), 0, k); else this.kids.push(k); k.parentNode = this; void focused; return k; }
    contains(x: any): boolean { for (let n = x; n; n = n.parentNode) if (n === this) return true; return false; }
    setAttribute(k: string, v: any) { this.attrs[k] = String(v); } removeAttribute(k: string) { delete this.attrs[k]; } getAttribute(k: string) { return this.attrs[k] ?? null; } hasAttribute(k: string) { return k in this.attrs; }
    get dataset() { return Object.fromEntries(Object.keys(this.attrs).filter((k) => k.startsWith('data-')).map((k) => [camel(k), this.attrs[k]])); }
    get id() { return this.attrs.id ?? ''; } get name() { return this.attrs.name ?? ''; } set name(v: string) { this.attrs.name = v; } get type() { return this.attrs.type ?? (this.nodeName === 'INPUT' ? 'text' : ''); } set type(v: string) { this.attrs.type = v; }
    all(): El[] { return this.kids.flatMap((k) => [k, ...k.all()]); }
    get options() { return this.all().filter((x) => x.nodeName === 'OPTION'); } get elements() { return this.all().filter((x) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(x.nodeName)); }
    get selected() { return this.picked; } set selected(v: boolean) { this.picked = v; }
    get selectedIndex() { const o = this.options, i = o.findIndex((x) => x.picked); return i < 0 && this.typed !== '' ? (o.length ? 0 : -1) : i; } set selectedIndex(n: number) { this.options.forEach((o, i) => { o.picked = i === n; }); this.typed = null; }
    get defaultValue() { return this.attrs.value ?? ''; } set defaultValue(v: string) { this.attrs.value = String(v); }
    get value(): string { return this.nodeName === 'SELECT' ? this.options[this.selectedIndex]?.value ?? '' : this.nodeName === 'OPTION' ? this.attrs.value ?? this.textContent : this.typed ?? this.defaultValue; }
    set value(v: string) { if (this.nodeName === 'SELECT') { this.options.forEach((o) => { o.picked = o.value === String(v); }); this.typed = this.options.some((o) => o.picked) ? null : ''; } else if (this.nodeName === 'OPTION') this.attrs.value = String(v); else this.typed = String(v); }
    matches(s: string) { return s.split(',').some((x) => { const m = x.trim().match(/^([a-z]*)(?:#([\w-]+))?(?:\[([\w-]+)(?:\^?="?([^"\]]*)"?)?\])?$/i); return !!m && (!m[1] || this.nodeName === m[1].toUpperCase()) && (!m[2] || this.id === m[2]) && (!m[3] || (m[3] in this.attrs && (m[4] === undefined || (x.includes('^=') ? this.attrs[m[3]].startsWith(m[4]) : this.attrs[m[3]] === m[4])))); }); }
    closest(s: string): any { for (let n: any = this; n && n.nodeType === 1; n = n.parentNode) if (n.matches(s)) return n; return null; }
    focus() { const was = doc.activeElement; if (was === this) return; if (was && was !== doc.body) { fire(was, 'blur', { relatedTarget: this }, false); fire(was, 'focusout', { relatedTarget: this }); } doc.activeElement = this; fire(this, 'focusin', { relatedTarget: was }); }
    blur() { doc.activeElement = doc.body; fire(this, 'focusout', { relatedTarget: null }); }
    reset() { this.elements.forEach((x) => { x.typed = null; }); }
    get isConnected() { return doc.contains(this); } getRootNode() { return doc; }
  }
  function fire(target: any, type: string, more: Row = {}, bubbles = true) {
    const path: any[] = []; for (let n = target; n; n = n.parentNode) path.push(n); if (path.at(-1) === doc) path.push(window);
    const e: any = { type, target, bubbles, cancelable: true, defaultPrevented: false, timeStamp: Date.now(), button: 0, isTrusted: true, ...more, preventDefault() { e.defaultPrevented = true; }, stopPropagation() { e.stop = true; }, stopImmediatePropagation() { e.stop = e.now = true; } };
    const call = (n: any, capture: boolean) => { for (const [t, f, c] of [...(n.on || [])]) if (t === type && c === capture && !e.now) { e.currentTarget = n; (f.handleEvent ? f.handleEvent(e) : f.call(n, e)); } };
    for (const n of [...path].reverse()) if (!e.stop) call(n, true);
    for (const n of bubbles ? path : [target]) if (!e.stop) call(n, false);
    return e;
  }
  doc = new El(9, '#document');
  const html = new El(1, 'html'), head = new El(1, 'head'), body = new El(1, 'body'); doc.appendChild(html); html.appendChild(head); html.appendChild(body);
  const stubs: Row = {}; let made = 0;
  const stub = (s: string): any => (stubs[s] ||= { textContent: '', hidden: true, innerHTML: '', style: {}, dataset: {}, files: [], addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, focus() {}, click() {}, remove() {} });
  Object.assign(doc, {
    documentElement: html, head, body, activeElement: body, defaultView: window, title: '', visibilityState: 'visible', hidden: false, compatMode: 'CSS1Compat', oninput: null,
    createElement: (t: string) => new El(1, t), createElementNS: (ns: string, t: string) => Object.assign(new El(1, t), { namespaceURI: ns }), createComment: (t: string) => Object.assign(new El(8, '#comment'), { data: t }),
    createTextNode: (t: string) => Object.assign(new El(3, '#text'), { data: String(t) }), querySelectorAll: () => [], getSelection: () => null,
    // the engine's own boxes: the pop-up form is read from the HTML the engine wrote
    querySelector: (s: string) => (s === '#view' || s === '#mform [name]' ? null : s === '#mform' ? (/id="mform"/.test(stub('#mbox').innerHTML) ? { elements: [1], values: boxes(stub('#mbox').innerHTML), querySelectorAll: () => [], addEventListener() {} } : null) : stub(s)),
  });
  const win = new Target() as any;
  Object.assign(window, {
    window, document: doc, on: win.on, addEventListener: (t: string, f: any, o?: any) => window.on.push([t, f, !!(o?.capture ?? o)]), removeEventListener: (t: string, f: any) => { window.on = window.on.filter((x: any) => !(x[0] === t && x[1] === f)); },
    dispatchEvent: (e: any) => { for (const [t, f] of [...window.on]) if (t === e.type) f(e); return true; },
    Event: class { type: string; constructor(t: string) { this.type = t; } }, HashChangeEvent: class { type: string; constructor(t: string) { this.type = t; } }, HTMLIFrameElement: class {}, getSelection: () => null,
    FormData: class { all: [string, string][]; constructor(f: any) { this.all = f.values ? Object.entries(f.values) : f.elements.map((x: any) => [x.name, x.value]); } *[Symbol.iterator]() { yield* this.all; } get(k: string) { return this.all.find((x) => x[0] === k)?.[1] ?? null; } },
    MutationObserver: class { observe() {} disconnect() {} }, sessionStorage: { getItem: () => null, setItem() {} }, localStorage: { getItem: () => null, setItem() {} },
    URL: { createObjectURL: () => 'blob:', revokeObjectURL() {} }, scrollY: 0, scrollTo() {}, matchMedia: () => ({ matches: false }), location: { pathname: '/deals/D-1001', href: 'http://crm/deals/D-1001', protocol: 'http:' },
    history: { replaceState() {}, pushState() {} }, navigator: { userAgent: 'test' }, console, JSON, Math, Date, Blob, clearTimeout, clearInterval,
    setTimeout: (f: any, ms: number) => { const t = setTimeout(f, ms); t.unref?.(); return t; }, setInterval: (f: any, ms: number) => { const t = setInterval(f, ms); t.unref?.(); return t; },
  });
  const sent: { url: string; body: any }[] = [];
  window.fetch = async (url: string, o: any) => { sent.push({ url, body: o?.body ? JSON.parse(o.body) : null }); return { ok: true, json: async () => ({ notes: [], members: [] }) }; };
  return { window, doc, body, fire, stub, sent, make: () => { made++; return new El(1, 'div'); } };
}

