// Extracts the original Funding CRM (single index.html) into the Next.js app:
//   app/legacy.css                  original styles, unchanged
//   public/legacy/crm-engine.js     original view engine, patched only for URL routing + pdf loading
//   public/legacy/table-labels.js   original head helper (mobile table labels)
//   public/legacy/pdf.worker.js     bundled pdf.js worker (unchanged)
//   public/legacy/pdf.js            bundled pdf.js library (unchanged)
// Usage: node scripts/extract-legacy.mjs ../funding-crm/index.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src) throw new Error('Pass the path to the original index.html');
const lines = readFileSync(src, 'utf8').split('\n');

const idx = (pred, from = 0) => {
  for (let i = from; i < lines.length; i++) if (pred(lines[i])) return i;
  throw new Error('Marker not found');
};
const out = (rel, text) => {
  const p = resolve(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
  console.log('wrote', rel, (text.length / 1024).toFixed(0) + ' KB');
};

// ---- CSS
const s0 = idx(l => l.trim() === '<style>');
const s1 = idx(l => l.trim() === '</style>', s0);
out('app/legacy.css', '/* Original Funding CRM styles, extracted verbatim. Do not edit by hand: re-run npm run extract. */\n' + lines.slice(s0 + 1, s1).join('\n') + '\n');

// ---- head helper (mobile stacked-table labels)
const h = idx(l => l.startsWith('<script>new MutationObserver'));
out('public/legacy/table-labels.js', lines[h].replace(/^<script>/, '').replace(/<\/script>$/, '') + '\n');

// ---- engine
const e0 = idx(l => l.trim() === '<script>', s1);
const e1 = idx(l => l.trim() === '</script>', e0);
let engine = lines.slice(e0 + 1, e1).join('\n');

const patch = (from, to, expected) => {
  const n = engine.split(from).length - 1;
  if (n !== expected) throw new Error(`Patch expected ${expected} match(es), found ${n}: ${from.slice(0, 60)}`);
  engine = engine.split(from).join(to);
};

// 1. Router shim: the original routes on location.hash (#deals, #deal-D-1001).
//    The Next.js app uses real paths (/deals, /deals/D-1001); __R translates both ways.
const shim = `
/* ---- Next.js routing shim (added) ----
   Navigation goes through the Next.js router (window.__crmNav, set by components/shell/RouterBridge).
   RouterBridge re-renders the engine whenever the URL changes, including back/forward. */
const __R={
  toPath(h){h=String(h==null?'':h).replace(/^#/,'');if(!h||h==='home')return '/';const m=h.match(/^deal-(.+)$/);if(m)return '/deals/'+encodeURIComponent(m[1]);return '/'+h.split('/').map(encodeURIComponent).join('/')},
  get hash(){const p=location.pathname.replace(/^\\/+|\\/+$/g,'').split('/').map(decodeURIComponent);if(!p[0])return '';if(p[0]==='deals'&&p[1])return '#deal-'+p[1];return '#'+p[0]},
  set hash(v){const path=this.toPath(v);if(path!==location.pathname&&window.__crmNav){window.__crmNav(path);return}if(path!==location.pathname)history.pushState(null,'',path);dispatchEvent(new HashChangeEvent('hashchange'))}
};
/* React pages and the React shell subscribe to this to redraw when data changes. */
const __notify=()=>{if(window.__CRM){window.__CRM.v++;dispatchEvent(new Event('crm:change'))}};
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="#"]');if(!a||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();if(a.hasAttribute('data-act'))return;__R.hash=a.getAttribute('href')},true);
`;
if (!engine.startsWith('{')) throw new Error('Engine block not found');
engine = '{' + shim + engine.slice(1);

patch('location.hash', '__R.hash', 19);
patch("history.replaceState(null,'','#lenders')", "history.replaceState(null,'','/lenders')", 1);
patch("try{history.replaceState(null,'','#'+h)}catch(e){}", "try{history.replaceState(null,'',__R.toPath(h))}catch(e){}", 1);

// 2. Saving notifies React (data changed).
patch("const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};",
  "const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}__notify()};", 1);

// 3. render(): the sidebar, mobile menu, workspace name and user chip are React components now.
//    Pages converted to React have no #view element, so the engine skips drawing the page body there.
const r0 = engine.indexOf('function render(){');
const r1 = engine.indexOf('const rerender=', r0);
if (r0 < 0 || r1 < 0) throw new Error('render() not found');
const oldRender = engine.slice(r0, r1);
const titleLine = oldRender.match(/\n\s*(document\.title=[^\n]*)\n/);
if (!titleLine) throw new Error('render() title line not found');
engine = engine.slice(0, r0) + `function render(){
  R=parse();
  const vEl=$('#view');const v=vEl?(R.name==='deal'?dealView(R.arg):VIEWS[R.name](R.arg)):'';if(typeof bellRender==='function')bellRender();
  if(vEl)vEl.innerHTML=v;
  ${titleLine[1]}
  __notify();
}
` + engine.slice(r1);

// 4. Data bridge for React: live state, the original helper functions (so numbers and formats stay identical),
//    and setters for engine view state that some actions read.
patch("if(S.settings.theme)document.documentElement.dataset.theme=S.settings.theme;save();render();",
  "if(S.settings.theme)document.documentElement.dataset.theme=S.settings.theme;" +
  "window.__CRM={get S(){return S},v:0," +
  "h:{esc,money,short,ago,fdate,parseDay,startDay,localISO,pl,stage,sIdx,open,user,initials,deal,lender,need,missing,last,stalled,estComm,paper,docsFor,allContacts,calEvents,conn,first}," +
  "c:{DAY,DOCS,PRODUCTS,DAYN}," +
  "ui:{setCalSel(v){calSel=v},getCalSel(){return calSel}}," +
  "render:()=>render()};" +
  "save();render();dispatchEvent(new Event('crm:ready'));", 1);

// 5. pdf.js: the original injected inline <script type=text/plain> blocks; load the same code from files instead.
const pdfOld = engine.match(/function loadPdf\(\)\{[^\n]*/);
if (!pdfOld) throw new Error('loadPdf not found');
engine = engine.replace(pdfOld[0],
  "function loadPdf(){if(pdfReady)return pdfReady;const ld=s=>new Promise((res,rej)=>{const sc=document.createElement('script');sc.src=s;sc.onload=res;sc.onerror=()=>rej(new Error('PDF reader did not load'));document.head.appendChild(sc)});pdfReady=ld('/legacy/pdf.worker.js').then(()=>ld('/legacy/pdf.js')).then(()=>{const L=window.pdfjsLib||window['pdfjs-dist/build/pdf'];if(!L)throw new Error('PDF reader did not load');return L}).catch(e=>{pdfReady=null;throw e});return pdfReady}");

// ---- icon set used by the sidebar (original SVG paths), for the React shell
const icLine = engine.split('\n').find(l => l.startsWith('const IC={'));
if (!icLine) throw new Error('IC icon map not found');
const IC = new Function('return ' + icLine.replace(/^const IC=/, '').replace(/;\s*$/, ''))();
out('lib/crm/icons.ts', '// Original sidebar icon paths (SVG inner markup). Generated by scripts/extract-legacy.mjs.\nexport const IC: Record<string, string> = ' + JSON.stringify(IC, null, 2) + ';\n');

out('public/legacy/crm-engine.js', '/* Original Funding CRM view engine. Generated by scripts/extract-legacy.mjs; patched only for routing and pdf loading. */\n' + engine + '\n');

// ---- pdf.js blocks
const block = id => {
  const a = idx(l => l.startsWith(`<script type="text/plain" id="${id}">`));
  const b = idx(l => l.endsWith('</script>'), a);
  const body = lines.slice(a, b + 1).join('\n');
  return body.replace(`<script type="text/plain" id="${id}">`, '').replace(/<\/script>$/, '') + '\n';
};
out('public/legacy/pdf.worker.js', block('pdfjs-worker-src'));
out('public/legacy/pdf.js', block('pdfjs-lib-src'));
