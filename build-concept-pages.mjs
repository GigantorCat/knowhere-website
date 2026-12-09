#!/usr/bin/env node
/* build-concept-pages.mjs — THE CONCEPT PAGE GENERATOR (Lane 4 §1, Muppet 17 Sep 2026).
   Generalises the goated hand-built Collision Theory page (build-concept-collision.js, 16 Sep) to every
   nominated concept. A stranger clicks an ad, lands here, and drags a real knowscape without an account.

   INPUT   SCAPES-PROPOSED.json (nominate-scapes.mjs) · the app manifest · the flat widget store and its
           sidecar meta · big-ideas.json (per TOPIC) · the ITW scene store (per TOPIC) · the prerequisite
           graph (on the manifest, with its plain-English `because`).
   OUTPUT  hsc/<subject>/<slug>.html or vce/<subject>/<slug>.html · widgets/<slug>-<subject>.html ·
           sitemap.xml regenerated · one shared template, right here in this file.

   ONE PAGE PER CONCEPT, NOT PER CELL. A cross-cert concept serves an HSC cell and a VCE cell from one URL,
   named for its primary cert, with both curricula in the eyebrow and in the JSON-LD alignment. This is the
   Collision Theory precedent (it lives at /hsc/chemistry/collision-theory and says "also VCE" in the
   eyebrow), and it is also the only shape that does not hand Google two URLs with identical bodies.

   Dry-run by default; --apply writes. Backups .bak-<stamp>. Receipts read back from disk. The teal sources
   in the app repo are opened read-only and never written.                                                */
import fs from 'node:fs';
import path from 'node:path';
import { VCAA_LINE } from './vcaa-ack.mjs';   /* the VCAA acknowledgement, VCE pages only (11 Oct 2026) */
import { phoneLayer, PHONE_FILE, MOBFIX_ID, OLD_MOBFIX_ID } from './phone-layer.mjs';   /* the app's phone layer (7 Dec 2026) */

const APPLY = process.argv.includes('--apply');
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
/* --only rebuilds the sitemap from a partial set — it is a dry-run lens, never a write mode */
if (ONLY && process.argv.includes('--apply')) { console.error('✗ --only is dry-run only (it would trim the sitemap)'); process.exit(1); }
/* --widgets-only (8 Dec 2026): refresh widgets/<slug>-<subject>.html from the app's current widget store and nothing
   else: no page, no sitemap. Pages have since been edited by other scripts (pass bar, hub links), so a full --apply is
   not a refresh. Lists the widgets that would change; with --apply writes just those, backed up, read back. */
const WIDGETS_ONLY = process.argv.includes('--widgets-only');
const ROOT = process.cwd();
const APP = process.env.KW_APP ? path.resolve(process.env.KW_APP) : path.join(ROOT, '..', '..', 'Backend', 'knowhereApp');
const FLAT = path.join(APP, 'widgets-cache', 'concepts');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

/* The ™ rides the wordmark in the lockup only, never inline in prose (ruled 17 Sep 2026). The site's own
   header does not carry it yet; flip this the day the site-wide lockup lands and re-run — so a regen can
   never silently revert it back off. */
const TM = false;

const die = m => { console.error('✗ ' + m); process.exit(1); };
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/* the ITW beats and the sidecar prose both mark emphasis with *stars* */
const stars = s => esc(s).replace(/\*([^*]+)\*/g, '<b>$1</b>');

/* ── the app is the authority for its own palette and its own accent bake ── */
const appHtml = fs.readFileSync(path.join(APP, 'knowhere.html'), 'utf8');
const pi = appHtml.indexOf('const SUBJECT_COLORS={');
if (pi < 0) die('SUBJECT_COLORS not found in knowhere.html');
const SUBJECT_COLORS = new Function(appHtml.slice(pi, appHtml.indexOf('};', pi) + 2) + '; return SUBJECT_COLORS;')();
/* SUBJECT_COLORS only covers 9 subjects. The app's own SUBJECTS tables carry a colour for 31 ids, keyed
   both bare and hsc-prefixed, and by display name — lift all three so a subject is not left on brat green,
   which is the CTA colour and would make the accent say nothing. */
const SUBJECT_HUE = new Map();
for (const m of appHtml.matchAll(/\{id:'([a-z0-9-]+)',name:'([^']+)',icon:'[^']*',color:'(#[0-9A-Fa-f]{6})'/g)) {
  SUBJECT_HUE.set(m[1], m[3]);
  SUBJECT_HUE.set(m[1].replace(/^hsc-/, ''), SUBJECT_HUE.get(m[1].replace(/^hsc-/, '')) || m[3]);
  SUBJECT_HUE.set(m[2].toLowerCase(), m[3]);
}
const accentFor = (cert, dir, subject) =>
  SUBJECT_HUE.get(canonId(cert, dir)) || SUBJECT_HUE.get(`${cert}-${dir}`) || SUBJECT_HUE.get(dir)
  || SUBJECT_HUE.get(String(subject).toLowerCase()) || SUBJECT_COLORS[dir] || SUBJECT_COLORS['default'];

/* WHAT THE PRODUCT ACTUALLY SHIPS is the app's own subject tables — 15 HSC + 16 VCE, the doctrine's 31.
   The manifest carries concepts for subjects that are NOT in release 1 (Cat, 17 Sep: "exclude — it is not
   in the curriculum for release 1"). A public page for a subject the app does not have is a promise it
   cannot keep, so the gate is derived from the product, not from a list anyone has to remember to update. */
const SHIPPED = new Set();
for (const m of appHtml.matchAll(/\{id:'([a-z0-9-]+)',name:'[^']+',icon:'[^']*',color:'#[0-9A-Fa-f]{6}'/g)) SHIPPED.add(m[1]);
/* the manifest's subject name and the app's id differ in three places */
const ID_ALIAS = { 'hsc-english-advanced': 'hsc-english', 'vce-physical-education': 'phys-ed' };
function canonId(cert, dir) { const k = `${cert}-${dir}`; return ID_ALIAS[k] || (cert === 'hsc' ? k : dir); }
/* exact only. A loose `hsc-${dir}` fallback let VCE Modern History through on the strength of HSC Modern
   History existing — and put "also VCE Decolonisation" on a page for a subject release 1 does not have. */
const isShipped = (cert, dir) => SHIPPED.has(canonId(cert, dir));

const srv = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
const ai = srv.indexOf('function injectAccent(html, accent) {');
if (ai < 0) die('injectAccent not found in server.js');
let depth = 0, ei = ai, open = false;
for (; ei < srv.length; ei++) { const ch = srv[ei]; if (ch === '{') { depth++; open = true; } else if (ch === '}') { depth--; if (open && depth === 0) { ei++; break; } } }
const injectAccent = new Function(srv.slice(ai, ei) + '; return injectAccent;')();

/* ── the data ── */
const scapes = JSON.parse(fs.readFileSync('SCAPES-PROPOSED.json', 'utf8'));
/* W9-YEAR-11 (5 Oct 2026): the public Year 11 pages have their own picks (nominate-scapes.mjs --level=11 → SCAPES-Y11.json)
   and their own addresses, /<cert>/year-11/<subject>/<slug> (D42). A page is built only while its cohort has a live
   release; until then it does not exist anywhere — not on disk, not in the sitemap, not as a link from another page. */
const Y11_DIR = 'year-11';
const scapesY11 = fs.existsSync('SCAPES-Y11.json') ? JSON.parse(fs.readFileSync('SCAPES-Y11.json', 'utf8')) : { cells: [], pages: [] };
const targetsY11 = [];
const manifest = JSON.parse(fs.readFileSync(path.join(APP, 'generated-concepts.json'), 'utf8'));
/* W9-YEAR-11: KW_REGISTRY points the generator at a planted registry copy (the same switch the server's gates use), so a
   proof run can build the Year 11 pages before 4 Jan without touching pipeline/cohorts.json */
const REGISTRY = process.env.KW_REGISTRY ? path.resolve(process.env.KW_REGISTRY) : path.join(APP, 'pipeline', 'cohorts.json');
/* s7-y11-fence: cohorts with no live release (pipeline/cohorts.json) — their mappings do not exist to the public site yet */
const darkCohorts = new Set(Object.entries(JSON.parse(fs.readFileSync(REGISTRY, 'utf8'))).filter(([k, v]) => !k.startsWith('_') && v && v.releases && !Object.values(v.releases).some(r => r && r.live === true)).map(([k]) => k));
const bigIdeas = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(APP, 'big-ideas.json'), 'utf8')).entries || {}));
const byId = new Map(manifest.concepts.map(c => [c.id, c]));
const bySlug = new Map(manifest.concepts.map(c => [c.slug, c]));

/* reverse prerequisite edges: what is built ON this concept */
const builtOn = new Map();
for (const c of manifest.concepts) for (const p of c.prerequisites || []) {
  if (!builtOn.has(p.slug)) builtOn.set(p.slug, []);
  builtOn.get(p.slug).push({ slug: c.slug, because: p.because, strength: p.strength });
}

/* the ITW scene store, indexed by what the files SAY they are — never by a recomputed slug.
   Two slug rules coexist on this project and a third (non-ASCII) lurks in these filenames:
   using-br-nsted-lowry-theory is on disk for "Using Brønsted–Lowry Theory". */
const itw = new Map();
const itwRoot = path.join(APP, 'itw-scenes');
for (const disc of fs.readdirSync(itwRoot)) {
  const dir = path.join(itwRoot, disc);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    const t = j.topic; if (!t) continue;
    const win = (j.candidates || [])[j.winner || 0];
    if (!win) continue;
    /* keyed lower-case: the store carries "Chemistry/polymers" where the manifest says "Chemistry/Polymers" */
    itw.set(`${t.subject}/${t.name}`.toLowerCase(), { analogy: win.analogy, domain: win.domain, beats: win.beats || {} });
  }
}

/* every concept that will have a page — so an internal link only ever points at one that exists */
const pageFor = new Map();
const flatFiles = fs.readdirSync(FLAT);
const fileById = new Map();
for (const f of flatFiles) { const m = /^(cpt_[0-9a-f]+)--(.+)\.html$/.exec(f); if (m) fileById.set(m[1], f); }

const metaOf = id => {
  const f = fileById.get(id); if (!f) return null;
  try { return JSON.parse(fs.readFileSync(path.join(FLAT, f.replace(/\.html$/, '.meta.json')), 'utf8')); } catch { return null; }
};
const subjSlug = s => String(s).toLowerCase().replace(/&/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const targets = scapes.pages.filter(p => !ONLY || p.slug === ONLY);
/* A page's URL must not depend on which subjects happen to be in this run — otherwise adding a subject
   silently moves a page that is already live and already in an ad. So the home cell is derived from the
   CONCEPT's own mappings: HSC before VCE, then alphabetical, preferring the mapping that matches the
   concept's discipline. Discipline alone is not enough — 'history' covers both HSC Modern History and
   VCE History: Revolutions, and would split one subject across two folders. */
function homeOf(concept) {
  /* s7-y11-fence (30 Sep 2026): a Year 11 absorb must never move a live URL. Mappings from a cohort with no
     live release are ignored, and a Year 12 mapping wins the home whenever the concept has one — 4 live
     pages (antimicrobial resistance, redox, calorimetry, empirical formulae) would otherwise have jumped
     from /vce/ to /hsc/ on the next run once HSC Year 11 absorbed them. Verified: 0 of 177 homes change. */
  const all = (concept.curriculumMappings || []).filter(m => m.subject && !darkCohorts.has(String(m.origin || '').split('/')[0]));
  const y12 = all.filter(m => (m.level || 'Year 12') === 'Year 12');
  const ms = y12.length ? y12 : all;
  if (!ms.length) return null;
  /* CERT FIRST: if a concept is on an HSC syllabus at all, the page is an HSC page. NSW is the larger
     market and its exams run first, so "HSC Mathematics Advanced" must not end up living under VCE Maths
     Methods because the two share a discipline. Discipline only breaks ties WITHIN the chosen cert —
     which is what keeps Research Methods in Psychology rather than alphabetically in Biology. */
  const cert = ms.some(m => m.curriculum === 'HSC') ? 'HSC' : ms[0].curriculum;
  const own = ms.filter(m => m.curriculum === cert).sort((a, b) => String(a.subject).localeCompare(String(b.subject)));
  const d = subjSlug(concept.discipline || '');
  return own.find(m => subjSlug(m.subject) === d) || own[0];
}
/* W9-YEAR-11 · A LIVE URL NEVER MOVES. A page already on disk keeps its address, whatever its concept's mappings say
   today. Found 5 Oct: since 17 Sep the manifest re-filed 5 live pages wholly into the Year 11 cohorts (empirical formulae,
   polymerisation, market equilibrium, scheduling, index laws) and HSC Year 12 absorbed 3 VCE Economics pages, so a plain
   re-run would have dropped 5 from the sitemap and moved 3 from /vce/ to /hsc/. Pinned, they rebuild where they are,
   from the cell they were nominated for. */
const certOf = h => (h.curriculum === 'HSC' ? 'hsc' : 'vce');
const onDiskHome = new Map();
for (const cert of ['hsc', 'vce']) {
  if (!fs.existsSync(cert)) continue;
  for (const d of fs.readdirSync(cert)) {
    if (d === Y11_DIR || !fs.statSync(path.join(cert, d)).isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(cert, d))) if (f.endsWith('.html')) onDiskHome.set(f.slice(0, -5), { cert, dir: d });
  }
}
const pinned = [];
const skipped = [];
for (const p of targets) {
  const concept = byId.get(p.id);
  let home = concept && homeOf(concept);
  const was = onDiskHome.get(p.slug);
  /* also pinned: a live page whose home would become a Year 11 cohort mapping once that cohort goes live — it stays the
     page it went live as, and the Year 11 framing lives on the /year-11/ pages */
  if (concept && was && (!home || certOf(home) !== was.cert || subjSlug(home.subject) !== was.dir || /^(hsc|vce)-y11\//.test(String(home.origin || '')))) {
    home = p.home = p.cells.find(c => certOf(c) === was.cert && subjSlug(c.subject) === was.dir) || p.cells[0];
    pinned.push(`${was.cert}/${was.dir}/${p.slug}`);
  }
  if (!home) { skipped.push([p.slug, 'no curriculum mapping']); continue; }
  /* a concept that is Year 11 alone never gets a NEW address outside /year-11/ — its page, if any, comes from SCAPES-Y11 */
  if (!was && (home.level || 'Year 12') !== 'Year 12') { skipped.push([p.slug, 'Year 11 only — no new page at a Year 12 address']); continue; }
  const cert = p.home ? was.cert : certOf(home);
  p.cert = cert;
  p.dir = p.home ? was.dir : subjSlug(home.subject);
  p.homeSubject = home.subject;
  if (!isShipped(cert, p.dir)) { skipped.push([p.slug, `${home.curriculum} ${home.subject} is not in release 1`]); continue; }
  p.url = `https://knowhere.me/${cert}/${p.dir}/${p.slug}`;
  p.file = path.join(cert, p.dir, p.slug + '.html');
  pageFor.set(p.slug, p);
}
/* W9-YEAR-11: the Year 11 pages — one per Year 11 cell, only while that cohort is live */
for (const p of (scapesY11.pages || []).filter(q => !ONLY || q.slug === ONLY)) {
  const cell = p.cells[0];
  const cert = certOf(cell);
  if (darkCohorts.has(`${cert}-y11`)) { skipped.push([p.slug, `Year 11 ${cell.curriculum} is not live yet`]); continue; }
  if (!byId.get(p.id)) { skipped.push([p.slug, 'not in the manifest']); continue; }
  if (pageFor.has(p.slug) || onDiskHome.has(p.slug)) { skipped.push([p.slug, 'already has a page (its URL never moves)']); continue; }
  p.level = 'Year 11';
  p.home = { ...cell, level: 'Year 11' };
  p.cert = cert;
  p.dir = subjSlug(cell.subject);
  p.homeSubject = cell.subject;
  if (!isShipped(cert, p.dir)) { skipped.push([p.slug, `${cell.curriculum} ${cell.subject} is not in release 1`]); continue; }
  p.url = `https://knowhere.me/${cert}/${Y11_DIR}/${p.dir}/${p.slug}`;
  p.file = path.join(cert, Y11_DIR, p.dir, p.slug + '.html');
  pageFor.set(p.slug, p);
  targetsY11.push(p);
}
const live = [...targets, ...targetsY11].filter(p => pageFor.get(p.slug) === p);
if (skipped.length) {
  const why = new Map();
  for (const [, reason] of skipped) why.set(reason, (why.get(reason) || 0) + 1);
  console.log('\nnot built:');
  for (const [reason, n] of [...why].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)} pages · ${reason}`);
}
console.log(`${targets.length} nominated · ${scapes.cells.length} cells`);
console.log(`Year 11: ${(scapesY11.pages || []).length} nominated · ${(scapesY11.cells || []).length} cells · ${targetsY11.length} live`);
if (pinned.length) { console.log('\npinned — live address kept, the manifest has moved on:'); for (const f of pinned) console.log('  · ' + f); }

/* ── the shared template ───────────────────────────────────────────────────────────────────────────── */
const CSS = `
h1,h2,h3{text-transform:lowercase}
html,body{margin:0;padding:0;background:#070708}
.kw-c *{margin:0;padding:0;box-sizing:border-box}
.kw-c{--bg:#08090B;--panel:#101318;--line:#22262E;--ink:#EDEDE8;--ink-dim:#8A9096;--accent:#7BEA5A;--brat:#7BEA5A;--neuro:#9B5AEA;--subj:__ACCENT__;background:var(--bg);color:var(--ink);font-family:'Geist',-apple-system,sans-serif;-webkit-font-smoothing:antialiased;padding:0 0 100px;overflow-x:clip}
.kw-c a{text-decoration:none}
.kw-c nav{position:sticky;top:0;z-index:200;display:flex;align-items:center;gap:16px;padding:14px 34px;backdrop-filter:blur(20px) saturate(150%);-webkit-backdrop-filter:blur(20px) saturate(150%);background:rgba(7,7,8,0.62);border-bottom:1px solid rgba(255,255,255,0.08)}
.kw-c .mark-wrap{position:relative;width:30px;height:30px;display:grid;place-items:center;flex-shrink:0}
.kw-c .mark-glow{position:absolute;inset:-8px;border-radius:50%;background:radial-gradient(circle,rgba(123,234,90,.55),transparent 70%);animation:kwBreathe 3s ease-in-out infinite;pointer-events:none}
@keyframes kwBreathe{0%,100%{transform:scale(1);opacity:.5}50%{transform:scale(1.35);opacity:.15}}
@keyframes kwMarkPulse{0%,100%{color:#EDEDE8}50%{color:#7BEA5A}}
.kw-c .navmark{position:relative;z-index:1;display:flex;color:#EDEDE8;animation:kwMarkPulse 4.2s ease-in-out infinite}
.kw-c .wordmark{font-size:16.5px;font-weight:700;letter-spacing:-0.04em;color:var(--ink)}
.kw-c .wordmark sup{font-size:.5em;font-weight:600;vertical-align:super;letter-spacing:0;color:var(--ink-dim)}
.kw-c nav .links{flex:1;display:flex;gap:22px;justify-content:flex-end;align-items:center;flex-wrap:wrap}
.kw-c nav .links a{font-size:13px;font-weight:500;color:var(--ink-dim);transition:color .16s}
.kw-c nav .links a:hover{color:var(--ink)}
@media (max-width:820px){.kw-c nav .links a:not(.nav-cta){display:none}.kw-c nav{padding:12px 18px}}
.kw-c .nav-cta,.kw-c .nav-cta:link,.kw-c .nav-cta:visited{font-size:13px;font-weight:700;color:#070708;background:var(--accent);border-radius:12px;padding:10px 18px;display:inline-block;box-shadow:0 6px 22px rgba(123,234,90,.25);transition:transform .18s;white-space:nowrap}
.kw-c .nav-cta:hover{transform:translateY(-1px)}
.kw-c .login{display:inline-block;padding:10px 18px;font-size:13px;font-weight:700;letter-spacing:-0.01em;color:#070708!important;background:#EDECE8;border-radius:12px;box-shadow:0 6px 22px rgba(237,236,232,.18);transition:transform .16s,background .16s}
.kw-c .login:hover{transform:translateY(-1px);background:#fff}
.kw-c .wrap{max-width:1120px;margin:0 auto;padding:0 20px}
.kw-c .mono{font-family:'JetBrains Mono',monospace;font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:var(--ink-dim)}
.kw-c .hero{padding-block:clamp(44px,8vh,90px) 26px}
.kw-c .eyebrow{display:flex;align-items:center;justify-content:space-between;gap:10px 18px;flex-wrap:wrap;margin-bottom:18px}
.kw-c .eyebrow .lhs{color:var(--subj)}
.kw-c .eyebrow .lhs b{color:var(--ink-dim);font-weight:400}
.kw-c .eyebrow .lhs a{color:inherit;border-bottom:1px solid color-mix(in srgb,currentColor 40%,transparent)}.kw-c .eyebrow .lhs a:hover{border-bottom-color:currentColor}
.kw-c .eyebrow .rhs{display:inline-flex;align-items:center;gap:8px;color:var(--brat)}
.kw-c .live-dot{width:7px;height:7px;border-radius:50%;background:var(--brat);animation:kwPulse 2s ease-in-out infinite}
@keyframes kwPulse{50%{opacity:.3}}
.kw-c h1{font-size:clamp(40px,7.6vw,92px);font-weight:800;letter-spacing:-0.045em;line-height:.98;margin:0 0 20px;text-wrap:balance}
.kw-c .big{font-size:clamp(18px,2.2vw,24px);line-height:1.42;color:var(--ink);max-width:40ch;font-weight:500;letter-spacing:-0.01em}
.kw-c .big em{font-style:normal;color:var(--subj)}
.kw-c .big small{display:block;margin-top:14px;font-size:14.5px;font-weight:400;color:var(--ink-dim);max-width:56ch;line-height:1.55}
.kw-c .panel{background:var(--panel);border:1px solid var(--line);border-top:3px solid var(--subj);border-radius:18px;overflow:hidden;margin:26px 0 0}
.kw-c .chrome{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--line);font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:var(--ink-dim);flex-wrap:wrap}
.kw-c .chrome .l{color:var(--subj)}
.kw-c .chrome .r{color:var(--brat)}
.kw-c .panel iframe{border:0;width:100%;height:960px;background:var(--bg);display:block;transition:height .25s ease}
@media (max-width:700px){.kw-c .panel iframe{height:820px}}
.kw-c .section{max-width:1120px;margin:64px auto 0;padding:0 20px}
.kw-c h2{font-size:clamp(28px,4.4vw,46px);font-weight:900;letter-spacing:-0.03em;line-height:1.02;margin:10px 0 18px;text-wrap:balance}
.kw-c h2 .s{color:var(--subj)}
.kw-c .prose{max-width:62ch;font-size:16px;line-height:1.66;color:var(--ink-dim)}
.kw-c .prose p+p{margin-top:14px}
.kw-c .prose b{color:var(--ink);font-weight:600}
.kw-c .catch{margin-top:22px;border:1px solid var(--line);border-left:3px solid #FAC775;border-radius:12px;padding:14px 16px;font-size:14.5px;line-height:1.6;color:var(--ink-dim);max-width:62ch}
.kw-c .catch b{color:#FAC775;font-weight:600}
.kw-c .points{list-style:none;margin-top:22px;display:grid;gap:9px;max-width:62ch}
.kw-c .points li{position:relative;padding-left:26px;font-size:15.5px;line-height:1.55;color:var(--ink-dim)}
.kw-c .points li:before{content:'';position:absolute;left:8px;top:.62em;width:6px;height:6px;border-radius:50%;background:var(--subj)}
.kw-c .under{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:22px}
.kw-c .edge{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px 18px 16px;display:flex;flex-direction:column;gap:8px}
.kw-c a.edge:hover{border-color:color-mix(in srgb,var(--subj) 60%,transparent)}
.kw-c .edge .k{font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.16em;text-transform:uppercase;color:var(--ink-dim)}
.kw-c .edge .n{font-size:18px;font-weight:700;letter-spacing:-0.02em;color:var(--ink);text-transform:lowercase}
.kw-c .edge .why{font-size:14px;line-height:1.55;color:var(--ink-dim)}
.kw-c .edge .why b{color:var(--subj);font-weight:500}
.kw-c .edge.root{border-style:dashed;border-color:color-mix(in srgb,var(--subj) 55%,transparent);background:color-mix(in srgb,var(--subj) 6%,transparent)}
.kw-c .rest{margin-top:22px;border:1px solid var(--line);border-radius:16px;overflow:hidden}
.kw-c .rest a,.kw-c .rest span{display:flex;align-items:center;gap:12px;padding:13px 16px;font-size:15px;color:var(--ink-dim);border-bottom:1px solid var(--line)}
.kw-c .rest a:last-child,.kw-c .rest span:last-child{border-bottom:0}
.kw-c .rest a{color:var(--ink)}
.kw-c .rest a:hover{background:rgba(255,255,255,.03)}
.kw-c .rest .lk{font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-dim);margin-left:auto;white-space:nowrap}
.kw-c .rest a .lk{color:var(--subj)}
.kw-c .cta{max-width:1120px;margin:80px auto 0;padding:0 20px}
.kw-c .cta-box{border:1px solid var(--line);border-radius:22px;padding:clamp(26px,4vw,44px);background:linear-gradient(168deg,rgba(123,234,90,.07),rgba(10,10,12,.2) 60%);text-align:center}
.kw-c .cta-box h2{margin:0 0 8px}
.kw-c .cta-box h2 .g{color:var(--brat)}
.kw-c .cta-box .lead{color:var(--ink-dim);font-size:16px;line-height:1.6;max-width:52ch;margin:0 auto 24px}
.kw-c .doors{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.kw-c .door{font-family:inherit;font-size:15px;font-weight:700;letter-spacing:-0.01em;border-radius:12px;padding:14px 22px;display:inline-block;text-transform:lowercase;transition:transform .18s;cursor:pointer}
.kw-c .door:hover{transform:translateY(-1px)}
.kw-c .door.pri,.kw-c .door.pri:link,.kw-c .door.pri:visited{color:#070708;background:var(--brat);box-shadow:0 6px 22px rgba(123,234,90,.25)}
.kw-c .door.sec,.kw-c .door.sec:link,.kw-c .door.sec:visited{color:#fff;background:transparent;border:1px solid var(--brat)}
.kw-c .pass-line{margin:20px auto 0;font-size:14.5px;line-height:1.6;color:var(--ink-dim);max-width:60ch}
.kw-c .pass-line b{color:#DCC8FA;font-weight:600}
.kw-c .pass-line .d{font-family:'JetBrains Mono',monospace;color:var(--neuro);font-weight:500}
.kw-c [data-pass-fallback]{display:none}
/* the 2026 exam pass, in the same purple language as the pricing card (KW:PASS4) — purple is the pass,
   brat is the action, so this never competes with the button above it */
.kw-c .passbox{--kwp:#9B5AEA;--kwp2:#DCC8FA;margin:22px auto 0;max-width:62ch;border:1px solid rgba(155,90,234,.55);border-radius:16px;background:linear-gradient(168deg,rgba(155,90,234,.13),rgba(10,10,13,.6));box-shadow:0 14px 40px rgba(155,90,234,.12);padding:16px 18px;text-align:left;display:grid;grid-template-columns:1fr auto;gap:14px 22px;align-items:center}
.kw-c .passbox .t{font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:var(--kwp2);margin:0 0 7px}
.kw-c .passbox p{margin:0;font-size:15px;line-height:1.6;color:var(--ink-dim)}
.kw-c .passbox p b{color:#fff;font-weight:700}
.kw-c .passbox .rhs{text-align:right;white-space:nowrap}
.kw-c .passbox .rhs .amt{display:block;font-size:26px;font-weight:800;letter-spacing:-.03em;color:#fff;line-height:1}
.kw-c .passbox .pill{display:inline-flex;align-items:center;gap:7px;margin-top:8px;border:1px solid rgba(155,90,234,.6);border-radius:99px;padding:6px 13px;font-family:'JetBrains Mono',monospace;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--kwp2)}
.kw-c .passbox .pill b{color:#fff;font-size:14px;letter-spacing:0;font-weight:800}
@media (max-width:560px){.kw-c .passbox{grid-template-columns:1fr}.kw-c .passbox .rhs{text-align:left}}
/* specificity 0,4,0 so it beats .passbox's own display:grid when the sale closes */
.kw-c .passbox.kw-pass[data-closed]{display:none}
.kw-c .kw-pass[data-closed]{display:none}
.kw-c .hand{margin-top:26px;padding-top:22px;border-top:1px solid var(--line)}
.kw-c .hand .fr{font-size:14.5px;color:var(--ink-dim);margin:0 0 12px}
.kw-c .kw-hand{font-family:inherit;font-size:15px;font-weight:700;letter-spacing:-.01em;text-transform:lowercase;color:#fff;background:transparent;border:1px solid var(--brat);border-radius:12px;padding:14px 22px;cursor:pointer;transition:background .18s,color .18s,transform .18s}
.kw-c .kw-hand:hover{background:var(--brat);color:#070708;transform:translateY(-1px)}
.kw-c .share{margin-top:18px;display:flex;justify-content:center;gap:10px;flex-wrap:wrap;align-items:center}
.kw-c .share button{font-family:'JetBrains Mono',monospace;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:var(--ink-dim);background:transparent;border:1px solid var(--line);border-radius:9px;padding:9px 14px;cursor:pointer;transition:all .2s}
.kw-c .share button:hover{border-color:var(--ink-dim);color:var(--ink)}
.kw-c .share button.did{border-color:var(--brat);color:var(--brat)}
.kw-c .crumbs{margin-top:44px;font-family:'JetBrains Mono',monospace;font-size:10.5px;letter-spacing:0.12em;text-transform:uppercase;color:var(--ink-dim);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.kw-c .crumbs a{color:var(--ink-dim)}
.kw-c .crumbs a:hover{color:var(--ink)}
.kw-c button:focus-visible,.kw-c a:focus-visible{outline:2px solid var(--brat);outline-offset:3px}
@media (prefers-reduced-motion:reduce){.kw-c *{animation:none!important;transition:none!important}}
`;

/* the widget wrapper: MOBFIX (id kwSiteFix) + the app's phone layer (HIDE_CSS in the head, the shared boot after the
   widget) + the kwFit beacon. Phone layer added 7 Dec 2026 (Cat: "not squished but some not displaying properly"):
   the old kwMobFix sheet locked 123 of 186 pictures at a 2:1 strip on a phone and cut off what was drawn below it.
   See phone-layer.mjs for the why. Desktop is untouched. */
const { PHONE_CSS, PHONE_JS, PHONE_TAG, MOBFIX } = phoneLayer(APP);

const beacon = id => `<script>/* kwFit: the widget tells the page how tall it is, so the frame fits it (F14: never a viewport min-height inside a frame) */
(function(){function h(){return Math.ceil(document.documentElement.scrollHeight);}function send(){try{parent.postMessage({kwH:h(),kwId:'${id}'},'*');}catch(e){}}
if(window.ResizeObserver){new ResizeObserver(send).observe(document.body);}window.addEventListener('load',send);setTimeout(send,600);setTimeout(send,2000);})();</script>`;

const WORDMARK = `know<b>here</b>${TM ? '<sup>™</sup>' : ''}`;

const certName = c => (c === 'hsc' ? 'HSC' : 'VCE');
const linkTo = slug => { const p = pageFor.get(slug); return p ? `/${p.cert}/${p.level === 'Year 11' ? Y11_DIR + '/' : ''}${p.dir}/${p.slug}` : null; };
const titleOf = slug => { const c = bySlug.get(slug); const m = c && metaOf(c.id); return (m && m.title) || String(slug).replace(/-s-/g, "'s-").replace(/-/g, ' '); };
const firstSentence = s => { const m = /^[\s\S]*?[.!?](\s|$)/.exec(String(s || '')); return (m ? m[0] : String(s || '')).trim(); };

function buildPage(p) {
  const concept = byId.get(p.id) || die('no manifest concept for ' + p.slug);
  const meta = metaOf(p.id) || die('no sidecar meta for ' + p.slug);
  const accent = accentFor(p.cert, p.dir, p.subject);
  const home = p.home || homeOf(concept);
  /* the eyebrow and the JSON-LD alignment name only subjects the product actually has — an "also VCE
     Modern History" on a page would advertise a subject that is not in release 1 */
  const cells = [home, ...p.cells.filter(c =>
    !(c.curriculum === home.curriculum && c.topic === home.topic)
    && isShipped(c.curriculum === 'HSC' ? 'hsc' : 'vce', subjSlug(c.subject)))];
  const cellRec = (p.level === 'Year 11' ? scapesY11 : scapes).cells.find(c => c.curriculum === home.curriculum && c.subject === home.subject && c.topic === home.topic);
  const idea = bigIdeas.get(`${home.subject}/${home.topic}`);
  /* An ITW scene belongs to a TOPIC and its analogy names ONE concept in that topic. When that is not this
     concept, the analogy is about something else on the same page as a big claim — "Fusion works like..."
     at the top of the nuclear fission page. So the scene is used only when its own subject fits this
     concept; otherwise the section falls back to the topic's big idea and this concept's own explanation. */
  const rawScene = itw.get(`${home.subject}/${home.topic}`.toLowerCase());
  const stem = w => w.replace(/(ies)$/, 'y').replace(/(es|s)$/, '');
  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'for', 'with', 'its', 'their', 'how', 'why', 'works', 'work', 'like', 'is', 'are']);
  const words = x => String(x).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(stem);
  let scene = null, sceneSubject = null;
  if (rawScene) {
    sceneSubject = String(rawScene.analogy).split(/ works? like /i)[0];
    const bag = new Set([...words(meta.title), ...words(p.slug), ...(concept.knowledgeTags || []).flatMap(t => words(t))]);
    const sw = words(sceneSubject);
    if (!sw.length || sw.some(w => bag.has(w))) scene = rawScene;
  }
  const title = meta.title || titleOf(p.slug);
  /* The level is DERIVED, never assumed. Six concepts in the full map are Year 11 only — a page that says
     Year 12 over a Year 11 concept is wrong in the description, in the JSON-LD and to the reader. */
  const levels = new Set((concept.curriculumMappings || []).map(m => m.level).filter(Boolean));
  const level = p.level || (levels.has('Year 12') ? 'Year 12' : (levels.has('Year 11') ? 'Year 11' : 'Year 12'));
  /* W9-YEAR-11: a Year 11 page talks like the app's Year 11 view — the marker, not the examiner. S9's Year 11 assessment
     line when the picture has one; no box at all when it does not (the Year 12 exam line is never shown to Year 11). */
  const Y11P = p.level === 'Year 11';
  const y11Copy = Y11P ? (((meta.levelCopy || {})['Year 11']) || {}) : null;
  const catchBox = Y11P
    ? (y11Copy.assessment ? `<div class="catch"><b>what markers look for</b> — ${stars(y11Copy.assessment)}</div>` : '')
    : (meta.exam ? `<div class="catch"><b>what examiners catch</b> — ${stars(meta.exam)}</div>` : '');

  /* ── 1. the widget: the app's own accent bake, done once at build ── */
  const srcFile = fileById.get(p.id) || die('no widget on disk for ' + p.slug);
  const raw = fs.readFileSync(path.join(FLAT, srcFile), 'utf8');
  const baked = injectAccent(raw, accent);
  if (/#3AADA0/i.test(baked)) die(`teal survived the bake in ${p.slug}`);
  /* "drag it" is a lie on a widget with nothing to drag. The verb follows what the widget actually has. */
  const draggable = /<input[^>]+type\s*=\s*["']?range/i.test(raw) || /(pointerdown|mousedown|touchstart)/i.test(raw);
  const verb = draggable ? 'drag it' : 'play with it';
  const heroVerb = draggable ? 'Drag it. Watch what actually changes.' : 'Try it. Watch what actually changes.';
  const widgetName = `${p.slug}-${p.dir}.html`;
  const widget = `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} — live knowscape</title>${MOBFIX}${PHONE_CSS}</head><body>
${baked}
${PHONE_TAG}
${beacon(p.slug)}</body></html>`;

  /* ── 2. the page ── */
  /* KW:HUBS-LINK 19 Oct 2026 — the eyebrow and crumbs link up to the subject hub (build-hub-pages.mjs) */
  const hubP = p.url.replace(/^https:\/\/knowhere\.me/, '').replace(/[^/]+$/, '');
  const certP = '/' + hubP.split('/')[1] + '/';
  const eyebrowMain = `<a href="${certP}">${home.curriculum}</a> · ${Y11P ? `<a href="${certP}year-11/">Year 11</a> · ` : ''}<a href="${hubP}">${home.subject}</a> · ${esc(home.topic)}`;
  const also = cells.slice(1).map(c => `${c.curriculum} ${esc(c.topic)}`).join(' · ');
  /* The description is budgeted tail-first: the curriculum sentence names NSW and Victoria on EVERY page
     (doctrine — never "Australia"), so it is reserved before the concept's own sentence is allowed in,
     and a long summary is trimmed at a word boundary rather than cutting the tail off. ~158 chars, the
     width Google actually shows. */
  const tail = ` A live knowscape — ${home.curriculum} ${home.subject}, ${level} in NSW and Victoria.`;
  const headBudget = 158 - tail.length;
  let head = firstSentence(meta.summary || meta.explanation).replace(/\s+/g, ' ').trim();
  if (head.length > headBudget) head = head.slice(0, headBudget).replace(/[\s,;:]+\S*$/, '').replace(/[.,;:]$/, '') + '…';
  const DESC = (head + tail).replace(/\s+/g, ' ');
  const TITLE = `${title.toLowerCase()} — ${home.curriculum} ${home.subject.toLowerCase()}${Y11P ? ' year 11' : ''}, live — knowhere`;

  const alignments = cells.map(c => ({
    '@type': 'AlignmentObject', alignmentType: 'educationalSubject',
    educationalFramework: Y11P ? (c.curriculum === 'HSC' ? `NSW Stage 6 ${c.subject} Year 11` : `VCE ${c.subject} Units 1&2`) : (c.curriculum === 'HSC' ? `NSW HSC ${c.subject}` : `VCE ${c.subject} Units 3&4`),
    targetName: c.topic,
  }));
  const LD = {
    '@context': 'https://schema.org', '@graph': [
      {
        '@type': 'LearningResource', '@id': p.url + '#resource', name: `${title} — live knowscape`, url: p.url,
        description: DESC, inLanguage: 'en-AU', learningResourceType: 'interactive resource', educationalLevel: level,
        teaches: meta.summary || meta.explanation || title,
        about: (concept.knowledgeTags || []).slice(0, 6).map(t => ({ '@type': 'Thing', name: String(t).replace(/-/g, ' ') })),
        educationalAlignment: alignments,
        isPartOf: { '@type': 'WebSite', '@id': 'https://knowhere.me/#site', name: 'knowhere', url: 'https://knowhere.me' },
        provider: { '@type': 'Organization', '@id': 'https://knowhere.me/#org', name: 'knowhere', legalName: 'Gigantor Studios Pty Ltd', url: 'https://knowhere.me' },
        isAccessibleForFree: true,
      },
      {
        '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'knowhere', item: 'https://knowhere.me/' },
          { '@type': 'ListItem', position: 2, name: `${home.curriculum} ${home.subject}${Y11P ? ' Year 11' : ''}`, item: 'https://knowhere.me' + hubP },
          { '@type': 'ListItem', position: 3, name: title, item: p.url },
        ],
      },
    ],
  };

  /* in the wild — the ITW scene's own analogy and beats, the topic's big idea underneath it */
  let wild = '';
  if (scene) {
    const b = scene.beats || {};
    wild = `
  <section class="section">
    <div class="mono">in the wild</div>
    <h2>${esc(String(scene.analogy).split(/ — |—/)[0].trim().replace(/[.!?]+$/, ''))}<span class="s">.</span></h2>
    <div class="prose">
      ${idea ? `<p>${esc(idea.canonical || idea.grounded)}</p>` : ''}
      ${b.setup ? `<p>${stars(b.setup)}</p>` : ''}
      ${b.action ? `<p>${stars(b.action)}</p>` : ''}
      ${b.result ? `<p>${stars(b.result)}</p>` : ''}
    </div>
    ${catchBox}
  </section>`;
  } else if (idea || catchBox) {
    wild = `
  <section class="section">
    <div class="mono">the one idea</div>
    <h2>why this one <span class="s">carries the topic.</span></h2>
    <div class="prose">${idea ? `<p>${esc(idea.canonical || idea.grounded)}</p>` : ''}${meta.summary && meta.summary !== meta.explanation ? `<p>${esc(meta.summary)}</p>` : ''}</div>
    ${catchBox}
  </section>`;
  }

  const points = (meta.points || []).length ? `
  <section class="section">
    <div class="mono">what you leave with</div>
    <h2>${['one thing', 'two things', 'three things', 'four things', 'five things'][Math.min(meta.points.length, 5) - 1]}, <span class="s">not forty.</span></h2>
    <ul class="points">${meta.points.map(x => `<li>${stars(x)}</li>`).join('')}</ul>
  </section>` : '';

  /* what's underneath — the prerequisite graph, with its plain-English reasons */
  const pre = (concept.prerequisites || []).map(x => ({ ...x, dir: 'sits under it' }));
  const post = (builtOn.get(p.slug) || []).slice(0, 4).map(x => ({ ...x, dir: 'built on it' }));
  const edges = [...pre, ...post];
  const card = e => {
    const href = linkTo(e.slug);
    const inner = `<span class="k">${e.dir}</span><span class="n">${esc(titleOf(e.slug).toLowerCase())}</span><span class="why"><b>because</b> ${esc(e.because || 'it is the same idea, one step along')}</span>`;
    return href ? `<a class="edge" href="${href}">${inner}</a>` : `<div class="edge">${inner}</div>`;
  };
  const under = `
  <section class="section">
    <div class="mono">what's underneath</div>
    <h2>${edges.length ? `nothing here is <span class="s">a standalone fact.</span>` : `nothing. <span class="s">this is where it starts.</span>`}</h2>
    <p class="prose">${edges.length
      ? `knowhere maps every concept to what it rests on and what rests on it — ${esc(String(pre.length))} underneath this one, ${esc(String(post.length))} built on top. Each one says <b>why</b>, in a sentence, not as an arrow on a diagram.`
      : `This concept has no prerequisites in knowhere's map — it is a root. Everything in the topic is built from here.`}</p>
    <div class="under">
      <div class="edge root"><span class="k">this concept</span><span class="n">${esc(title.toLowerCase())}</span><span class="why">${esc(firstSentence(meta.summary || meta.explanation))}</span></div>
      ${edges.map(card).join('\n      ')}
    </div>
  </section>`;

  /* the rest of the topic — titles, behind a lock. The personalisation layer is never on these pages. */
  const siblings = (cellRec ? cellRec.members : []).filter(m => m.id !== p.id);
  const rest = siblings.length ? `
  <section class="section">
    <div class="mono">the rest of ${esc(home.topic.toLowerCase())}</div>
    <h2>${esc(String(siblings.length))} more, <span class="s">same treatment.</span></h2>
    <p class="prose">Each one is its own knowscape in the app — built for how a particular student takes things in, not one explanation handed to everybody.</p>
    <div class="rest">${siblings.map(m => {
      const href = linkTo(m.slug);
      const name = esc(String(m.title || titleOf(m.slug)).toLowerCase());
      return href ? `<a href="${href}">${name}<span class="lk">live →</span></a>` : `<span>${name}<span class="lk">in the app</span></span>`;
    }).join('')}</div>
  </section>` : '';

  const shareUrl = `${p.url}?utm_source=share&utm_medium=concept&utm_campaign=kw-launch-2026&utm_content=${p.slug}`;

  return { widgetName, widget, accent, title, TITLE, DESC, html: `<!DOCTYPE html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="/">
<!-- KNOWHERE:CONCEPT-PAGE v2 · generated by build-concept-pages.mjs · DO NOT HAND-EDIT: re-run the generator. Not in SEO_PAGES; no regen touches it. -->
<title>${esc(TITLE)}</title>
<meta name="description" content="${esc(DESC)}">
<link rel="canonical" href="${p.url}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<meta name="theme-color" content="#070708">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="article">
<meta property="og:site_name" content="knowhere">
<meta property="og:url" content="${p.url}">
<meta property="og:title" content="${esc(TITLE)}">
<meta property="og:description" content="${esc(DESC)}">
<meta property="og:image" content="https://knowhere.me/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="knowhere — ${Y11P ? 'Year 11' : 'Year 12'} study built for your brain">
<meta property="og:locale" content="en_AU">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(TITLE)}">
<meta name="twitter:description" content="${esc(DESC)}">
<meta name="twitter:image" content="https://knowhere.me/og-image.png">
<script type="application/ld+json">${JSON.stringify(LD)}</script>
<script defer src="https://cloud.umami.is/script.js" data-website-id="ee8e1d64-1100-4281-8ca5-179736bcc3e0" data-auto-track="false" data-domains="knowhere.me,app.knowhere.me"></script>
<script defer src="/knowhere-pixel.js?v=4"></script>
<meta name="facebook-domain-verification" content="6rirzrujmmkavl0wh2oqnpaw8hikf5" />
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script src="/knowhere-marks.js?v=2"></script>
<script src="/knowhere-pass.js" defer></script>
<script src="/knowhere-handoff.js?v=3" defer></script><!-- KW:HANDOFF -->
<script src="/knowhere-passbar.js?v=7" defer data-where="concept:${p.slug}" data-pass="off" data-away=".cta-box"></script><!-- KW:PASSBAR · retirepass: data-pass="off" on every page -->
<style>${CSS.replace('__ACCENT__', accent)}</style>
</head>
<body>
<div class="kw-c">

  <nav>
    <a class="brand" href="/" style="display:flex;align-items:center;gap:9px">
      <span class="mark-wrap"><span class="mark-glow"></span><span class="navmark" data-kw-logo="24"></span></span>
      <span class="wordmark">${WORDMARK}</span>
    </a>
    <div class="links">
      <a href="/how-it-works">How it works</a>
      <a href="/experience-it">Experience it</a>
      <a href="/pricing">Pricing</a>
      <a href="/for-parents">For parents</a><a href="/for-teachers">For teachers</a><a href="/gamsat">GAMSAT</a>
      <a href="https://app.knowhere.me/login" class="login">Log in</a>
      <a class="nav-cta" data-kw-cta href="https://app.knowhere.me/signup?as=student">start your free week</a>
    </div>
  </nav>

  <header class="hero wrap">
    <div class="eyebrow mono">
      <span class="lhs">${eyebrowMain}${also ? ` <b>· also ${also}</b>` : ''}</span>
      <span class="rhs"><span class="live-dot"></span>live from the app</span>
    </div>
    <h1>${esc(title)}</h1>
    <p class="big">${stars(meta.explanation || meta.summary || '')}
      <small>This is the real knowscape from knowhere, not a picture of one. ${heroVerb}</small></p>

    <div class="panel">
      <div class="chrome"><span class="l">${esc(home.subject.toLowerCase())} · ${esc(home.topic.toLowerCase())} · ${esc(title.toLowerCase())}</span><span class="r">${verb} · it is yours</span></div>
      <iframe id="kwFrame" src="/widgets/${widgetName}" title="${esc(title)} — interactive knowscape" loading="eager" scrolling="no"></iframe>
    </div>
  </header>
${wild}${points}${under}${rest}

  <section class="cta">
    <div class="cta-box">
      <div class="mono" style="margin-bottom:12px">this is one of 865</div>
      <h2>they don't read it. <span class="g">they run it.</span></h2>
      <p class="lead">Every HSC and VCE concept in knowhere is built like this one — mapped to your curriculum, never capped by it. Free for a week. No lock-in, cancel inside the week and pay nothing.</p>
      <div class="doors">
        <a class="door pri" data-kw-cta href="https://app.knowhere.me/signup?as=student">start your free week →</a>
        <a class="door sec" href="/for-parents?as=parent">parent? start their free week →</a>
        <a class="door sec" data-kw-from="door-teacher" href="https://app.knowhere.me/signup?as=teacher">teacher? claim your founding seat&nbsp;→</a>
      </div>
      <p class="pass-line">Free for a week, then a plan you can stop any time.</p>${/* retirepass (15 Oct 2026): the 2026 exam pass box is gone for every year; the plain line is the markup */ ''}
      <div class="hand">
        <p class="fr">not your card? send it to whoever's is.</p>
        <button type="button" class="kw-hand" data-kw-handoff="concept:${p.slug}">send this to a parent</button>
      </div>
      <div class="share">
        <button type="button" id="kwShare">share this concept</button>
        <button type="button" id="kwCopy">copy the link</button>
      </div>
    </div>
    <div class="crumbs"><a href="/">knowhere</a><span>›</span><a href="${hubP}">${esc(home.curriculum.toLowerCase())} ${esc(home.subject.toLowerCase())}${Y11P ? ' year 11' : ''}</a><span>›</span><span style="color:var(--ink)">${esc(title.toLowerCase())}</span></div>
  </section>

  <knowhere-footer-nav></knowhere-footer-nav>
${p.cert === 'vce' ? '  ' + VCAA_LINE + '\n' : ''}
</div>
<script src="/knowhere-footer.js?v=27"></script>
<script src="/knowhere-mobile-menu.js?v=9" defer></script>
<script>
(function(){
  (function inj(){ if(!window.KnowhereMarks){ return setTimeout(inj,60); } document.querySelectorAll('[data-kw-logo]').forEach(function(el){ el.innerHTML=window.KnowhereMarks.logoSvg(parseInt(el.getAttribute('data-kw-logo')||'24',10)); }); })();
  var f=document.getElementById('kwFrame');
  window.addEventListener('message',function(e){ var d=e&&e.data; if(!d||d.kwId!==${JSON.stringify(p.slug)}||!d.kwH) return; var h=Math.max(420,Math.min(2600,d.kwH)); if(Math.abs(parseInt(f.style.height||0,10)-h)>8) f.style.height=h+'px'; });
  var url=${JSON.stringify(shareUrl)};
  var text=${JSON.stringify(String(title).toLowerCase() + ', as a thing you can drag — one ' + (Y11P ? 'Year 11' : 'Year 12') + ' ' + home.subject.toLowerCase() + ' concept from knowhere.')};
  function track(n,d){ try{ if(window.umami) window.umami.track(n,d||{}); }catch(e){} }
  function did(b,t){ var o=b.textContent; b.classList.add('did'); b.textContent=t; setTimeout(function(){ b.classList.remove('did'); b.textContent=o; },1800); }
  var sh=document.getElementById('kwShare'), cp=document.getElementById('kwCopy');
  if(!navigator.share) sh.style.display='none';
  sh.addEventListener('click',function(){ track('concept_share',{page:${JSON.stringify(p.slug)},via:'share'}); try{ navigator.share({title:${JSON.stringify(title + ' — knowhere')},text:text,url:url}).catch(function(){}); }catch(e){} });
  cp.addEventListener('click',function(){ track('concept_share',{page:${JSON.stringify(p.slug)},via:'copy'}); try{ navigator.clipboard.writeText(url).then(function(){ did(cp,'copied'); }); }catch(e){} });
})();
</script>
</body>
</html>
` };
}

/* ── build them all in memory first: all-or-nothing preflight ──────────────────────────────────────── */
/* A hand-built page OUTRANKS the generator. Collision Theory was written by hand and goated on 16 Sep;
   nothing generated goes over it. Anything on disk without this generator's own marker is left alone. */
const MARK = 'KNOWHERE:CONCEPT-PAGE v2';
const preserved = [];
const built = [];
for (const p of live) {
  if (fs.existsSync(p.file) && !fs.readFileSync(p.file, 'utf8').includes(MARK)) { preserved.push(p); continue; }
  built.push({ p, ...buildPage(p) });
}
if (preserved.length) { console.log('\nhand-built, left untouched:'); for (const p of preserved) console.log(`  · ${p.file}`); }

const warn = [];
for (const b of built) {
  if (!/in the wild|the one idea/.test(b.html)) warn.push(`${b.p.slug}: no in-the-wild section (no ITW scene, no big idea)`);
  if (b.DESC.length > 300) warn.push(`${b.p.slug}: description ${b.DESC.length} chars`);
  if (/\bevery subject\b/i.test(b.html)) die(`${b.p.slug}: "every subject" — it is 15 HSC and 16 VCE`);
  if (/\b(grade|ATAR|marks? improve|band 6)\b/i.test(b.html.replace(/what examiners catch[\s\S]*?<\/div>/g, ''))) warn.push(`${b.p.slug}: check for an outcome claim`);
  /* W9-YEAR-11: Year 11 has no external exam — a Year 11 page whose words still say exam, ATAR or Year 12 is wrong */
  if (b.p.level === 'Year 11') {
    /* S14-PREP (14 Oct 2026): VCAA's required acknowledgement says "past VCE exams" word for word — never a page fault, so it is skipped */
    const words = b.html.replace(/<div data-kw-vcaa[\s\S]*?<\/div>/g, ' ').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ');
    const hit = words.match(/\b(exams?|examiners?|ATAR|Year 12)\b/i);
    if (hit) warn.push(`${b.p.slug}: Year 11 page says "${hit[0]}"`);
  }
}

console.log(`\n${APPLY ? 'APPLY' : 'DRY RUN'} — ${built.length} pages, ${built.length} widgets`);
for (const b of built) console.log(`  ${b.p.file.padEnd(52)} ${String(b.html.length).padStart(7)}B  widget ${String(b.widget.length).padStart(7)}B  ${b.accent}  cells ${b.p.cells.length}`);
if (warn.length) { console.log('\nwarnings:'); for (const w of warn) console.log('  ⚠ ' + w); }

/* ── the sitemap: the concept URLs are APPENDED to whatever is already there, and the rows are rebuilt
   from disk every run, so this is idempotent and never drops a hand-authored row. ── */
function sitemapWith(files) {
  const xml = fs.readFileSync('sitemap.xml', 'utf8');
  const keep = xml.split('\n').filter(l => l.includes('<url>') && !/\/(hsc|vce)\//.test(l));
  const today = new Date().toISOString().slice(0, 10);
  const rows = files.map(f => `  <url><loc>https://knowhere.me/${f.replace(/\.html$/, '')}</loc><lastmod>${today}</lastmod><priority>0.7</priority></url>`);
  /* KW:HUBS-SITEMAP 19 Oct 2026 — subject hubs (build-hub-pages.mjs) are rows too: /hsc/, /hsc/biology/ … An existing hub row is
     kept verbatim so a concept regen does not churn its lastmod; a hub on disk with no row gets one. */
  const oldHub = new Map(xml.split('\n').filter(l => /<loc>https:\/\/knowhere\.me\/(hsc|vce)\/([^<]*\/)?<\/loc>/.test(l)).map(l => [l.match(/<loc>([^<]*)<\/loc>/)[1], l]));
  const hubDirs = [];
  const walkHubs = d => { if (!fs.existsSync(d)) return; if (fs.existsSync(path.join(d, 'index.html'))) hubDirs.push(d); for (const s of fs.readdirSync(d)) if (fs.statSync(path.join(d, s)).isDirectory()) walkHubs(path.join(d, s)); };
  walkHubs('hsc'); walkHubs('vce');
  const hubRows = hubDirs.map(d => `https://knowhere.me/${d.split(path.sep).join('/')}/`).sort()
    .map(u => oldHub.get(u) || `  <url><loc>${u}</loc><lastmod>${today}</lastmod><priority>${u.split('/').length <= 5 ? '0.8' : '0.7'}</priority></url>`);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + [...keep, ...hubRows, ...rows].join('\n') + '\n</urlset>\n';
}

/* every concept page already on disk (the hand-built Collision Theory page included) plus the new ones */
const onDisk = new Set();
for (const cert of ['hsc', 'vce']) {
  if (!fs.existsSync(cert)) continue;
  for (const d of fs.readdirSync(cert)) {
    const dir = path.join(cert, d);
    if (!fs.statSync(dir).isDirectory()) continue;
    /* W9-YEAR-11: /<cert>/year-11/<subject>/<slug> sits one folder deeper */
    if (d === Y11_DIR) { for (const s of fs.readdirSync(dir)) { const sd = path.join(dir, s); if (fs.statSync(sd).isDirectory()) for (const f of fs.readdirSync(sd)) if (f.endsWith('.html') && f !== 'index.html') onDisk.add(path.join(sd, f)); } continue; }
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.html') && f !== 'index.html') onDisk.add(path.join(cert, d, f));  /* index.html = a subject hub (build-hub-pages.mjs) */
  }
}
for (const b of built) onDisk.add(b.p.file);
/* A page on disk that nothing nominates any more is an orphan: it still serves, still goes in the sitemap,
   and now duplicates a page at the correct URL. Report it rather than quietly indexing both. */
const nominated = new Set(live.map(p => p.file));
const orphans = [...onDisk].filter(f => !nominated.has(f) && !preserved.some(p => p.file === f));
if (orphans.length) {
  console.log('\n⚠ ORPHANS — on disk, no longer nominated. Quarantine these before applying:');
  for (const o of orphans) console.log('    ' + o);
}

/* STALE WIDGETS — the same check, for widgets/. Two rules, both learned the hard way (17 Sep):
   1. A widget is only stale if NOTHING on the whole site references it — experience-it.html renders five
      hand-built demos that no concept page points at, and sweeping by concept pages alone would break it.
   2. A widget this generator did not write is NEVER swept, however unreferenced it is. Two hand-built
      knowscapes (fluvial geomorphology, June; an English writing-modes one, August) were only kept because
      Cat recognised one of them. Hand-built outranks the generator here exactly as it does for pages. */
try {
  const referenced = new Set();
  const walk = dir => { for (const f of fs.readdirSync(dir)) {
    if (/^(_|node_modules|\.git)/.test(f)) continue;
    const q = path.join(dir, f);
    if (fs.statSync(q).isDirectory()) { walk(q); continue; }
    if (!/\.(html|js|mjs)$/.test(f) || q.startsWith('widgets' + path.sep)) continue;
    for (const m of fs.readFileSync(q, 'utf8').matchAll(/widgets\/([A-Za-z0-9._-]+\.html)/g)) referenced.add(m[1]);
  } };
  walk('.');
  const mine = w => { const h = fs.readFileSync(path.join('widgets', w), 'utf8'); return (h.includes(OLD_MOBFIX_ID) || h.includes(MOBFIX_ID)) && h.includes('kwH'); };
  const staleWidgets = fs.readdirSync('widgets')
    .filter(f => f.endsWith('.html') && !f.includes('.bak') && !referenced.has(f) && mine(f));
  if (staleWidgets.length) {
    console.log('\n⚠ STALE WIDGETS — generator-written, referenced by nothing. Safe to quarantine:');
    for (const w of staleWidgets) console.log('    widgets/' + w);
  }
} catch (e) { console.log('  (widget sweep skipped: ' + e.message + ')'); }
const sitemap = sitemapWith([...onDisk].filter(f => !orphans.includes(f)).sort());
console.log(`\nsitemap: ${(sitemap.match(/<url>/g) || []).length} urls (${onDisk.size} concept pages)`);

{ const same = built.filter(b => fs.existsSync(b.p.file) && fs.readFileSync(b.p.file, 'utf8') === b.html).length;
  console.log(`pages identical to disk: ${same}/${built.length}${same < built.length ? ' — the rest would change on --apply' : ''}`); }
if (WIDGETS_ONLY) {
  const changed = built.filter(b => { const w = path.join('widgets', b.widgetName); return !fs.existsSync(w) || fs.readFileSync(w, 'utf8') !== b.widget; });
  console.log(`\n--widgets-only: ${changed.length}/${built.length} widget(s) differ from the app's current store`);
  for (const b of changed) console.log('  ~ widgets/' + b.widgetName + '  (' + fileById.get(b.p.id) + ')');
  if (!APPLY) { console.log('\nnothing written — re-run with --widgets-only --apply'); process.exit(0); }
  let bad = 0;
  for (const b of changed) {
    const w = path.join('widgets', b.widgetName);
    if (fs.existsSync(w)) { const dest = path.join('_concept-backups', stamp, w); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(w, dest); }
    fs.writeFileSync(w, b.widget);
    const wd = fs.readFileSync(w, 'utf8');
    if (wd !== b.widget || /#3AADA0/i.test(wd) || !wd.includes(MOBFIX_ID) || !wd.includes(PHONE_TAG) || !wd.includes('kwH') || !wd.includes(b.accent)) { console.log('  ✗ ' + w); bad++; }
  }
  if (!fs.existsSync(PHONE_FILE) || fs.readFileSync(PHONE_FILE, 'utf8') !== PHONE_JS) fs.writeFileSync(PHONE_FILE, PHONE_JS);
  if (bad) die(bad + ' widget receipt(s) failed');
  console.log(`  ✓ ${changed.length} widget(s) written and read back · backups _concept-backups/${stamp}/ · pages and sitemap untouched`);
  process.exit(0);
}
if (!APPLY) { console.log('\nnothing written — re-run with --apply'); process.exit(0); }

/* ── write ── */
fs.mkdirSync('widgets', { recursive: true });
if (!fs.existsSync(PHONE_FILE) || fs.readFileSync(PHONE_FILE, 'utf8') !== PHONE_JS) fs.writeFileSync(PHONE_FILE, PHONE_JS);   /* shared with the GAMSAT builder: same bytes */
for (const b of built) {
  fs.mkdirSync(path.dirname(b.p.file), { recursive: true });
  const wPath = path.join('widgets', b.widgetName);
  /* back up only what actually changes, and keep the backups out of the page folders — an idempotent
     re-run of this generator should leave no litter beside the pages it did not change */
  const bak = (f, next) => {
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') === next) return;
    const dest = path.join('_concept-backups', stamp, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, fs.readFileSync(f));
  };
  bak(b.p.file, b.html); bak(wPath, b.widget);
  fs.writeFileSync(wPath, b.widget);
  fs.writeFileSync(b.p.file, b.html);
}
if (fs.readFileSync('sitemap.xml', 'utf8') !== sitemap) { fs.mkdirSync(path.join('_concept-backups', stamp), { recursive: true }); fs.writeFileSync(path.join('_concept-backups', stamp, 'sitemap.xml'), fs.readFileSync('sitemap.xml')); }
fs.writeFileSync('sitemap.xml', sitemap);

/* ── receipts, read back from disk ── */
let bad = 0;
const check = (cond, name) => { console.log((cond ? '  ✓ ' : '  ✗ ') + name); if (!cond) bad++; };
console.log('\nreceipts (from disk):');
for (const b of built) {
  const pg = fs.readFileSync(b.p.file, 'utf8');
  const wd = fs.readFileSync(path.join('widgets', b.widgetName), 'utf8');
  const ok = pg.includes('<base href="/">') && pg.includes(esc(b.TITLE)) && pg.includes(`/widgets/${b.widgetName}`)
    && pg.includes('for-parents?as=parent') && pg.includes('signup?as=teacher') && pg.includes('knowhere-passbar.js?v=7') && !pg.includes('data-pass-days') && pg.includes('data-pass="off"') && pg.includes('data-kw-handoff') && pg.includes('knowhere-passbar.js')
    && pg.includes(`<link rel="canonical" href="${b.p.url}">`)
    && !/#3AADA0/i.test(wd) && wd.includes(MOBFIX_ID) && !wd.includes(OLD_MOBFIX_ID) && wd.includes(PHONE_TAG) && wd.includes('kwH') && wd.includes(b.accent);
  if (!ok) { console.log(`  ✗ ${b.p.file}`); bad++; }
}
check(bad === 0, `${built.length} pages + widgets complete`);
check(fs.readFileSync(PHONE_FILE, 'utf8') === PHONE_JS, `${PHONE_FILE} is the app's phone layer`);
const sm = fs.readFileSync('sitemap.xml', 'utf8');
check((sm.match(/<url>/g) || []).length === (sitemap.match(/<url>/g) || []).length, 'sitemap urls');
check(built.every(b => sm.includes(b.p.url)), 'every new page is in the sitemap');
check(sm.includes('https://knowhere.me/hsc/chemistry/collision-theory'), 'the hand-built Collision Theory page is in the sitemap too');
/* every internal concept link resolves to a file that exists — a paid destination must never 404 */
let links = 0, broken = 0;
for (const b of built) {
  const pg = fs.readFileSync(b.p.file, 'utf8');
  for (const m of pg.matchAll(/href="\/(hsc|vce)\/([^"?#]+)"/g)) { links++; if (!fs.existsSync(`${m[1]}/${m[2]}.html`)) { broken++; console.log(`    ✗ ${b.p.file} → /${m[1]}/${m[2]}`); } }
}
check(broken === 0, `${links} internal concept links, ${broken} broken`);
/* the app repo was opened read-only */
check(built.every(b => { const f = fileById.get(b.p.id); return fs.statSync(path.join(FLAT, f)).mtimeMs < Date.parse(stamp.slice(0, 10)) + 86400000; }), 'teal sources untouched');

if (bad) die(`${bad} receipt(s) failed`);
const litter = fs.existsSync(path.join('_concept-backups', stamp));
console.log(`\nWRITTEN · ${built.length} pages · ${built.length} widgets · sitemap.xml${litter ? ` · backups in _concept-backups/${stamp}/` : ' · nothing changed, no backups taken'}`);
