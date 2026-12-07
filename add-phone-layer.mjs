#!/usr/bin/env node
/* add-phone-layer.mjs — PUT THE APP'S PHONE LAYER INTO THE WIDGETS ALREADY ON THE SITE (7 Dec 2026).
   Cat: "hsc + vce ... not squished but then some not displaying properly" (Why health status varies: the lanes cut
   off, the picture a black strip). The old kwMobFix sheet locked 123 of 186 concept pictures at a 2:1 strip on a
   phone. The builders now add the layer themselves (phone-layer.mjs), but a full re-run of build-concept-pages.mjs
   would also pull in everything that has changed since (33 widgets the app has since regenerated, the pass-bar and
   link edits other scripts made to the pages), so this does only the one thing, in place:
     1. the old wrapper sheet (<style id="kwMobFix">, byte for byte) becomes MOBFIX (id kwSiteFix) + the app's HIDE_CSS;
     2. the shared boot (<script src="/knowhere-phone-layer.js?v=...">) goes in just before the kwFit beacon;
     3. knowhere-phone-layer.js is written from the app.
   A widget already carrying the layer only has its ?v= brought up to date. The widget itself is not touched.
   GAMSAT widgets are left to build-gamsat-page.mjs. Run from the site root:
     KW_APP=<app folder> node add-phone-layer.mjs            dry run: says what would change
     KW_APP=<app folder> node add-phone-layer.mjs --apply    writes; backups in _concept-backups/<stamp>/; reads back */
import fs from 'node:fs';
import path from 'node:path';
import { phoneLayer, PHONE_FILE, MOBFIX_ID, OLD_MOBFIX_ID, MOBFIX } from './phone-layer.mjs';

const APPLY = process.argv.includes('--apply');
const APP = process.env.KW_APP ? path.resolve(process.env.KW_APP) : path.join(process.cwd(), '..', '..', 'Backend', 'knowhereApp');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const die = m => { console.error('✗ ' + m); process.exit(1); };
if (!fs.existsSync('widgets') || !fs.existsSync('server.js')) die('run from the site root');

const { PHONE_CSS, PHONE_JS, PHONE_TAG } = phoneLayer(APP);
const OLD = MOBFIX.replace(`id="${MOBFIX_ID}"`, `id="${OLD_MOBFIX_ID}"`);
const BEACON = '<script>/* kwFit';
const TAG_RE = /<script src="\/knowhere-phone-layer\.js\?v=[0-9a-f]+"><\/script>/;

const plan = [];   /* [file, next] */
const skipped = [];
for (const f of fs.readdirSync('widgets').sort()) {
  if (!f.endsWith('.html') || f.includes('.bak') || f.startsWith('gamsat-')) continue;
  const file = path.join('widgets', f);
  const h = fs.readFileSync(file, 'utf8');
  let next;
  if (h.includes(OLD)) {
    if (h.split(OLD).length !== 2 || h.split(BEACON).length !== 2 || TAG_RE.test(h)) { skipped.push(f + ' (not the shape this expects)'); continue; }
    next = h.replace(OLD, MOBFIX + PHONE_CSS).replace(BEACON, PHONE_TAG + '\n' + BEACON);
  } else if (h.includes(`id="${MOBFIX_ID}"`) && TAG_RE.test(h)) {
    next = h.replace(TAG_RE, PHONE_TAG);   /* already has it: keep the version current */
  } else { if (h.includes(OLD_MOBFIX_ID)) skipped.push(f + ' (kwMobFix sheet differs from the standard one)'); continue; }
  if (next !== h) plan.push([file, next]);
}
const layerChanges = !fs.existsSync(PHONE_FILE) || fs.readFileSync(PHONE_FILE, 'utf8') !== PHONE_JS;
console.log(`add-phone-layer · app ${APP} · ${APPLY ? 'APPLY' : 'DRY'}`);
console.log(`  ${plan.length} widget(s) to change · ${PHONE_FILE} ${layerChanges ? 'to write' : 'unchanged'} · tag ${PHONE_TAG}`);
for (const s of skipped) console.log('  ⚠ skipped ' + s);
if (!APPLY) { for (const [f] of plan.slice(0, 5)) console.log('  ~ ' + f); if (plan.length > 5) console.log(`  … and ${plan.length - 5} more`); console.log('DRY: nothing written. Add --apply.'); process.exit(0); }

for (const [f, next] of [...plan, ...(layerChanges ? [[PHONE_FILE, PHONE_JS]] : [])]) {
  if (fs.existsSync(f)) { const dest = path.join('_concept-backups', stamp, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(f, dest); }
  fs.writeFileSync(f, next);
}
/* receipts, from disk */
let bad = 0;
for (const [f, next] of plan) {
  const h = fs.readFileSync(f, 'utf8');
  if (h !== next || !h.includes(`id="${MOBFIX_ID}"`) || h.includes(`id="${OLD_MOBFIX_ID}"`) || !h.includes(PHONE_TAG) || !h.includes('kwH')) { console.log('  ✗ ' + f); bad++; }
}
if (fs.readFileSync(PHONE_FILE, 'utf8') !== PHONE_JS) { console.log('  ✗ ' + PHONE_FILE); bad++; }
if (bad) die(bad + ' receipt(s) failed');
console.log(`  ✓ ${plan.length} widget(s) carry the phone layer · ${PHONE_FILE} matches the app · backups _concept-backups/${stamp}/`);
