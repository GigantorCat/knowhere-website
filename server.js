// knowhere.me — static site + waitlist API
// Serves every file in this folder and exposes:
//   POST /api/waitlist        → creates/updates a contact in Resend (segment: Waitlist)
//   POST /api/contact         → talk-to-us form → email to CONTACT_TO (default hello@knowhere.me) via Resend
//   GET  /api/waitlist/stats  → { total, teacherSeatsLeft }
// Env (Railway → Variables):
//   RESEND_API_KEY      full-access key (contacts + sending)
//   RESEND_SEGMENT_ID   the "Waitlist" segment id
//   FROM_EMAIL          e.g. "knowhere <hello@knowhere.me>"
//   CONTACT_TO          where talk-to-us messages land (default hello@knowhere.me)
//   TEACHER_SEATS       founding-teacher seats (default 50)
//   PORT                set by Railway

const express = require('express');
const path = require('path');
const emails = require('./emails');

const app = express();
const PORT = process.env.PORT || 3000;
const RESEND_KEY = process.env.RESEND_API_KEY || '';
const SEGMENT_ID = process.env.RESEND_SEGMENT_ID || '';
const FROM = process.env.FROM_EMAIL || 'knowhere <hello@knowhere.me>';
const TEACHER_SEATS = Number(process.env.TEACHER_SEATS || 50);
const SITE = process.env.SITE_URL || 'https://knowhere.me';
const ADMIN_KEY = process.env.ADMIN_KEY || '';
/* forward-key (17 Oct 2026): the app forwards every teacher join from ONE server address, so the per-IP limiter would
   refuse the 9th teacher in 10 minutes. The app sends this shared key in X-KW-Forward-Key and skips the limiter.
   Unset = no bypass for anyone. Set the same value as WAITLIST_FORWARD_KEY on the app service. */
const FORWARD_KEY = process.env.WAITLIST_FORWARD_KEY || '';
function trustedForward(req) {
  const k = String(req.get('x-kw-forward-key') || '');
  if (!FORWARD_KEY || k.length !== FORWARD_KEY.length) return false;
  return require('crypto').timingSafeEqual(Buffer.from(k), Buffer.from(FORWARD_KEY));
}

const TYPES = new Set(['student', 'parent', 'teacher']);
const STATES = new Set(['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT', 'Outside AU']);
const YEARS = new Set(['Year 12', 'Year 11', 'Year 10 or below', 'Both Year 11 & 12', 'Other']);
const PLANS = new Set(['core', 'pro', 'max', '']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '16kb' }));

// ---------- in-memory counters (re-seeded from Resend at boot) ----------
const stats = { total: 0, teachers: 0, seeded: false, byType: {}, byState: {}, byYear: {}, byPlan: {} };
const contacts = []; // {email, first_name, properties, created_at} — admin view + launch sends
function bump(o, k) { k = k || 'unknown'; o[k] = (o[k] || 0) + 1; }
function tally(c) { const p = c.properties || {}; bump(stats.byType, p.user_type); bump(stats.byState, p.state); bump(stats.byYear, p.year_level); bump(stats.byPlan, p.plan_interest); }

async function resend(method, url, body) {
  const res = await fetch('https://api.resend.com' + url, {
    method,
    headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = { raw: text }; }
  return { ok: res.ok, status: res.status, json };
}

async function seedStats() {
  if (!RESEND_KEY || !SEGMENT_ID) return;
  try {
    let after = null, total = 0, teachers = 0, guard = 0;
    do {
      const q = new URLSearchParams({ limit: '100' });
      if (after) q.set('after', after);
      const r = await resend('GET', `/segments/${SEGMENT_ID}/contacts?` + q.toString());
      if (!r.ok) { console.warn('[waitlist] seed failed', r.status, r.json); return; }
      const rows = (r.json && r.json.data) || [];
      for (const c of rows) {
        total++;
        const p = c.properties || {};
        if (p.user_type === 'teacher') teachers++;
        contacts.push({ email: c.email, first_name: c.first_name || '', properties: p, created_at: c.created_at, unsubscribed: !!c.unsubscribed });
        tally(c);
      }
      after = r.json && r.json.has_more && rows.length ? rows[rows.length - 1].id : null;
    } while (after && ++guard < 100);
    stats.total = total; stats.teachers = teachers; stats.seeded = true;
    console.log(`[waitlist] seeded: ${total} contacts, ${teachers} teachers`);
  } catch (e) { console.warn('[waitlist] seed error', e.message); }
}

// ---------- tiny per-IP rate limit ----------
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 8;
}

function clean(v, max = 120) {
  return String(v == null ? '' : v).replace(/[\x00-\x1f<>]/g, '').trim().slice(0, max);
}

// ---------- routes ----------
app.get('/api/waitlist/stats', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ total: stats.total, teacherSeatsLeft: Math.max(0, TEACHER_SEATS - stats.teachers), teacherSeatsTotal: TEACHER_SEATS });
});

// ---------- admin (ADMIN_KEY) ----------
function admin(req, res) { if (!ADMIN_KEY || req.query.key !== ADMIN_KEY) { res.status(401).json({ ok: false, error: 'nope' }); return false; } res.set('Cache-Control', 'no-store'); return true; }
app.get('/api/waitlist/admin', (req, res) => {
  if (!admin(req, res)) return;
  res.json({ total: stats.total, seeded: stats.seeded, teacherSeatsLeft: Math.max(0, TEACHER_SEATS - stats.teachers), byType: stats.byType, byState: stats.byState, byYear: stats.byYear, byPlan: stats.byPlan });
});
app.get('/api/waitlist/export.csv', (req, res) => {
  if (!admin(req, res)) return;
  const cols = ['email', 'first_name', 'user_type', 'state', 'year_level', 'plan_interest', 'school', 'source_page', 'acq_ad', 'acq_campaign', 'waitlist_position', 'founding_teacher_seat', 'joined_at'];
  const esc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [cols.join(',')].concat(contacts.map(c => cols.map(k => esc(k === 'email' ? c.email : k === 'first_name' ? c.first_name : c.properties[k])).join(',')));
  res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', 'attachment; filename="knowhere-waitlist.csv"');
  res.send(lines.join('\n'));
});

// one-click unsubscribe (HMAC link in every waitlist email) — the app's goat page, ported: tears out, hearts back
const { unsubPage } = require('./unsub-page');
app.all('/api/waitlist/unsubscribe', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  let email = ''; try { email = Buffer.from(String(req.query.e || ''), 'base64url').toString('utf8'); } catch (_) {}
  const ok = email && req.query.t === emails.unsubToken(email);
  if (!ok) return res.status(400).send(unsubPage({ state: 'bad' }));
  const back = String(req.query.resub || '') === '1';
  if (RESEND_KEY) { const r = await resend('PATCH', '/contacts/' + encodeURIComponent(email), { unsubscribed: !back }); if (!r.ok) console.warn('[waitlist] unsub failed', r.status, r.json); }
  const c = contacts.find(x => x.email === email); if (c) c.unsubscribed = !back;
  res.send(unsubPage({ state: back ? 'back' : 'out', resubUrl: back ? '' : emails.unsubUrl(email) + '&resub=1' }));
});
// admin preview of any email:  /api/waitlist/preview?key=…&which=welcome|t7|t3|t0|t4&type=student|parent|teacher  (t4 is students only)
app.get('/api/waitlist/preview', (req, res) => {
  if (!admin(req, res)) return;
  const type = String(req.query.type || 'student'), which = String(req.query.which || 'welcome');
  const args = { email: 'preview@knowhere.me', firstName: 'Cat', type, position: 42, teacherSeat: type === 'teacher' ? 7 : 0, launchDateStr: process.env.LAUNCH_DATE_STR || 'Monday 21 September', appUrl: process.env.APP_URL || 'https://app.knowhere.me' };
  const m = which === 'welcome' ? emails.welcome(args) : emails.build(which, args);
  if (!m) return res.status(404).send(`no ${which} email goes to ${type}s`);
  res.set('Content-Type', 'text/html; charset=utf-8').send(m.html);
});

// ---------- launch console (ADMIN_KEY): counts + one-click T-7 / T-3 / T-0 sends, per cohort ----------
const sent = {}; // stage -> { at, count } (in-memory guard against double-sends within a process lifetime)
async function sendStage(stage, launchDateStr, appUrl, testTo, testAs) {
  const emailsMod = emails;
  if (testTo) { const m = emailsMod.build(stage, { email: testTo, firstName: 'Cat', type: testAs || 'student', teacherSeat: testAs === 'teacher' ? 7 : 0, launchDateStr, appUrl }); if (!m) return { ok: false, sent: 0, failed: 1, detail: { message: `no ${stage} email goes to ${testAs || 'student'}s — pick another cohort` } }; const r = await resend('POST', '/emails', m); return { ok: r.ok, sent: r.ok ? 1 : 0, failed: r.ok ? 0 : 1, detail: r.json }; }
  // Build every message first, then batch: a stage can return null for a cohort (t4 is students only) and those are simply skipped.
  const msgs = contacts.filter(c => !c.unsubscribed).map(c => { const p = c.properties || {}; const type = TYPES.has(p.user_type) ? p.user_type : 'student';
      const m = emailsMod.build(stage, { email: c.email, firstName: c.first_name, type, teacherSeat: Number(p.founding_teacher_seat) || 0, launchDateStr, appUrl });
      return m && { from: m.from, reply_to: m.reply_to, to: [m.to], subject: m.subject, html: m.html, text: m.text, headers: m.headers, tags: [{ name: 'stage', value: stage }, { name: 'cohort', value: type }] }; }).filter(Boolean);
  let ok = 0, failed = 0;
  for (let i = 0; i < msgs.length; i += 100) {
    const batch = msgs.slice(i, i + 100);
    const r = await resend('POST', '/emails/batch', batch);
    if (r.ok) ok += batch.length; else { failed += batch.length; console.error('[launch] batch failed', r.status, JSON.stringify(r.json).slice(0, 300)); }
    await new Promise(r => setTimeout(r, 600));
  }
  sent[stage] = { at: new Date().toISOString(), count: ok };
  return { ok: failed === 0, sent: ok, failed };
}
app.get('/api/waitlist/launch', (req, res) => {
  if (!admin(req, res)) return;
  const key = encodeURIComponent(req.query.key), date = process.env.LAUNCH_DATE_STR || 'Monday 21 September', appUrl = process.env.APP_URL || 'https://app.knowhere.me';
  const live = contacts.filter(c => !c.unsubscribed).length, unsub = contacts.length - live;
  const row = (k, v) => `<tr><td style="padding:6px 14px 6px 0;color:#8C9389">${k}</td><td style="padding:6px 0;font-weight:600">${v}</td></tr>`;
  const stageBox = (st, label, note) => `<div style="border:1px solid #262B26;border-radius:12px;padding:16px 18px;margin:10px 0;background:#111311">
    <div style="font-weight:700;font-size:16px">${label} ${note ? `<span style="font-size:12px;color:#8C9389;font-weight:400;margin-left:8px">${note}</span>` : ''} ${sent[st] ? `<span style="font-size:12px;color:#7BEA5A;margin-left:8px">sent ${sent[st].count} at ${sent[st].at.slice(11,16)} UTC</span>` : ''}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <a href="/api/waitlist/preview?key=${key}&which=${st}&type=student" target="_blank" style="color:#9b9a96;font-size:13px;align-self:center">preview student</a>
      <a href="/api/waitlist/preview?key=${key}&which=${st}&type=parent" target="_blank" style="color:#9b9a96;font-size:13px;align-self:center">parent</a>
      <a href="/api/waitlist/preview?key=${key}&which=${st}&type=teacher" target="_blank" style="color:#9b9a96;font-size:13px;align-self:center">teacher</a>
      <form method="post" action="/api/waitlist/send?key=${key}" style="margin-left:auto;display:flex;gap:6px;align-items:center"><input type="hidden" name="stage" value="${st}"><input name="testTo" placeholder="test to (your email)" style="background:#0C0E0B;border:1px solid #262B26;border-radius:8px;color:#EDECE8;padding:8px 10px;font:inherit;width:190px"><select name="testAs" style="background:#0C0E0B;border:1px solid #262B26;border-radius:8px;color:#EDECE8;padding:8px;font:inherit"><option>student</option><option>parent</option><option>teacher</option></select><button style="background:transparent;border:1px solid #7BEA5A;color:#7BEA5A;border-radius:8px;padding:8px 12px;font:inherit;cursor:pointer">send test</button></form>
      <form method="post" action="/api/waitlist/send?key=${key}" onsubmit="return confirm('Send ${label} to ${live} people? This cannot be undone.')" style="display:flex;gap:6px;align-items:center"><input type="hidden" name="stage" value="${st}"><input type="hidden" name="confirm" value="YES"><button style="background:#7BEA5A;border:0;color:#070708;border-radius:8px;padding:9px 14px;font:700 14px Geist,inherit;cursor:pointer">send to ${live}</button></form>
    </div></div>`;
  res.set('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>launch console — knowhere</title></head>
  <body style="margin:0;background:#070708;color:#EDECE8;font-family:Geist,system-ui,sans-serif;padding:34px"><div style="max-width:720px;margin:0 auto">
  <p style="font-family:ui-monospace,monospace;font-size:11px;letter-spacing:.26em;color:#7BEA5A;margin:0 0 8px">LAUNCH CONSOLE</p>
  <h1 style="margin:0 0 18px;font-size:30px;letter-spacing:-.03em">the waitlist, right now.</h1>
  <table style="border-collapse:collapse;font-size:15px">${row('on the list', live)}${row('unsubscribed', unsub)}${row('students / parents / teachers', `${stats.byType.student || 0} / ${stats.byType.parent || 0} / ${stats.byType.teacher || 0}`)}${row('by state', Object.entries(stats.byState).map(([k, v]) => k + ' ' + v).join(' · ') || '—')}${row('founding seats left', Math.max(0, TEACHER_SEATS - stats.teachers))}${row('launch date in emails', date + ' <span style="color:#6B6A66;font-weight:400">(LAUNCH_DATE_STR in Railway)</span>')}${row('app link (T-0)', appUrl)}</table>
  <p style="color:#8C9389;font-size:13px;margin:18px 0 6px">Each button sends the real thing to everyone still subscribed, with per-cohort copy. Send yourself a test first. <a href="/api/waitlist/export.csv?key=${key}" style="color:#9b9a96">download CSV</a></p>
  ${stageBox('t7', 'T-7 · one week out')}${stageBox('t3', 'T-3 · three days out')}${stageBox('t0', 'T-0 · launch day')}${stageBox('t4', 'T+4 · send this to your parent', 'students only — parents and teachers are skipped automatically')}
  </div></body></html>`);
});
app.post('/api/waitlist/send', express.urlencoded({ extended: false }), async (req, res) => {
  if (!admin(req, res)) return;
  const stage = String(req.body.stage || ''); if (!emails.STAGES.includes(stage)) return res.status(400).send('bad stage');
  const date = process.env.LAUNCH_DATE_STR || 'Monday 21 September', appUrl = process.env.APP_URL || 'https://app.knowhere.me';
  const testTo = clean(req.body.testTo, 160);
  if (!testTo && req.body.confirm !== 'YES') return res.status(400).send('not confirmed');
  if (!testTo && sent[stage]) return res.status(409).send(`${stage} already sent at ${sent[stage].at} (${sent[stage].count}). Restart the service if you really need to resend.`);
  const r = await sendStage(stage, date, appUrl, testTo || null, clean(req.body.testAs, 10));
  res.set('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html><body style="background:#070708;color:#EDECE8;font-family:Geist,system-ui,sans-serif;padding:34px"><h1 style="letter-spacing:-.03em">${r.ok ? 'sent.' : 'hmm.'}</h1><p>${stage}: ${r.sent} sent, ${r.failed} failed${testTo ? ' (test → ' + testTo + ')' : ''}.</p>${r.detail && !r.ok ? '<pre style="color:#F15524">' + JSON.stringify(r.detail).slice(0, 500) + '</pre>' : ''}<p><a href="/api/waitlist/launch?key=${encodeURIComponent(req.query.key)}" style="color:#7BEA5A">← back to the console</a></p></body>`);
});

// for-teachers.html already polls this shape: { remaining, total }
app.get('/api/staffroom-seats', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ remaining: Math.max(0, TEACHER_SEATS - stats.teachers), total: TEACHER_SEATS });
});

app.post('/api/waitlist', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const b = req.body || {};
  if (b.website) return res.json({ ok: true, position: stats.total + 1 }); // honeypot: pretend
  if (!trustedForward(req) && limited(req.ip)) return res.status(429).json({ ok: false, error: 'Slow down — try again in a few minutes.' });

  const email = clean(b.email, 160).toLowerCase();
  const type = clean(b.type, 20).toLowerCase();
  const state = clean(b.state, 20);
  const year = clean(b.year, 30);
  const plan = clean(b.plan, 10).toLowerCase();
  const firstName = clean(b.firstName, 60);
  const school = clean(b.school, 120);
  const source = clean(b.source, 120);
  const acqAd = clean(b.acqAd, 60);            /* f32: the P-code from utm_content */
  const acqCampaign = clean(b.acqCampaign, 60);

  if (!EMAIL_RE.test(email)) return res.status(400).json({ ok: false, error: 'That email doesn\'t look right.' });
  if (!TYPES.has(type)) return res.status(400).json({ ok: false, error: 'Tell us who you are — student, parent or teacher.' });
  if (!STATES.has(state)) return res.status(400).json({ ok: false, error: 'Pick your state.' });
  if (!YEARS.has(year)) return res.status(400).json({ ok: false, error: 'Pick a year level.' });
  if (!PLANS.has(plan)) return res.status(400).json({ ok: false, error: 'Unknown plan.' });
  if (!RESEND_KEY) return res.status(503).json({ ok: false, error: 'Waitlist isn\'t wired up yet. Email hello@knowhere.me and we\'ll add you by hand.' });

  const position = stats.total + 1;
  const teacherSeat = type === 'teacher' && stats.teachers < TEACHER_SEATS ? stats.teachers + 1 : 0;
  const properties = {
    user_type: type, state, year_level: year, plan_interest: plan || 'none', school: school || 'none',
    source_page: source || 'direct', acq_ad: acqAd || 'none', acq_campaign: acqCampaign || 'none',
    waitlist_position: position, founding_teacher_seat: teacherSeat,
    joined_at: new Date().toISOString(),
  };
  const payload = { email, first_name: firstName || undefined, unsubscribed: false, properties, segments: SEGMENT_ID ? [{ id: SEGMENT_ID }] : undefined };

  try {
    let r = await resend('POST', '/contacts', payload);
    let existed = false;
    if (!r.ok && (r.status === 409 || /exist/i.test(JSON.stringify(r.json)))) {
      existed = true;
      // keep their original position; just refresh the details
      /* f32: acquisition is first-touch too — a returning submitter keeps the ad that introduced them */
      delete properties.waitlist_position; delete properties.founding_teacher_seat; delete properties.joined_at;
      delete properties.acq_ad; delete properties.acq_campaign;
      r = await resend('PATCH', '/contacts/' + encodeURIComponent(email), { first_name: firstName || undefined, properties, segments: payload.segments });
    }
    if (!r.ok) {
      console.error('[waitlist] resend error', r.status, r.json);
      return res.status(502).json({ ok: false, error: 'Couldn\'t save that just now. Try again, or email hello@knowhere.me.' });
    }
    if (!existed) {
      stats.total = position;
      if (teacherSeat) stats.teachers = teacherSeat;
      contacts.push({ email, first_name: firstName, properties, created_at: properties.joined_at }); tally({ properties });
      const mail = emails.welcome({ email, firstName, type, position, teacherSeat });
      resend('POST', '/emails', { from: mail.from, reply_to: mail.reply_to, to: [email], subject: mail.subject, html: mail.html, text: mail.text })
        .then(m => { if (!m.ok) console.warn('[waitlist] welcome email failed', m.status, m.json); }).catch(() => {});
    }
    return res.json({ ok: true, existed, position: existed ? null : position, teacherSeat: existed ? null : teacherSeat, teacherSeatsLeft: Math.max(0, TEACHER_SEATS - stats.teachers) });
  } catch (e) {
    console.error('[waitlist] error', e);
    return res.status(500).json({ ok: false, error: 'Something broke on our side. Email hello@knowhere.me and we\'ll add you.' });
  }
});

// ---------- GAMSAT early access (KW:GAMSAT, 12 Nov 2026) ----------
// POST /api/gamsat { email, sitting, source, acqAd, acqCampaign, website(honeypot) } → a Resend contact tagged as GAMSAT.
// Its own list, never the retired school waitlist: user_type 'gamsat' and plan_interest 'gamsat-<sitting>' on a new contact
// (both properties already exist in Resend, so no schema change). A contact who is already on file (a parent, a teacher) keeps
// their own details: only plan_interest is set, so they still show up in a GAMSAT filter. When RESEND_GAMSAT_SEGMENT_ID is set
// (the account's plan allowed 3 segments on 12 Nov, all in use) every sign-up also joins that segment. No welcome email yet:
// the copy is Cat's to approve. Same limiter as the waitlist.
const GAMSAT_SEGMENT_ID = process.env.RESEND_GAMSAT_SEGMENT_ID || '';
const SITTINGS = new Set(['march-2027', 'september-2027', 'unsure', '']);
app.post('/api/gamsat', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot: pretend
  if (limited(req.ip)) return res.status(429).json({ ok: false, error: 'Slow down — try again in a few minutes.' });
  const email = clean(b.email, 160).toLowerCase();
  const sitting = clean(b.sitting, 20).toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ ok: false, error: 'That email doesn\'t look right.' });
  if (!SITTINGS.has(sitting)) return res.status(400).json({ ok: false, error: 'Pick a sitting, or "not sure yet".' });
  if (!RESEND_KEY) return res.status(503).json({ ok: false, error: 'Sign-up isn\'t wired up yet. Email hello@knowhere.me and we\'ll add you by hand.' });
  const tag = 'gamsat-' + (sitting || 'unsure');
  const properties = {
    user_type: 'gamsat', plan_interest: tag, source_page: clean(b.source, 120) || '/gamsat',
    acq_ad: clean(b.acqAd, 60) || 'none', acq_campaign: clean(b.acqCampaign, 60) || 'none', joined_at: new Date().toISOString(),
  };
  try {
    let r = await resend('POST', '/contacts', { email, unsubscribed: false, properties, segments: GAMSAT_SEGMENT_ID ? [{ id: GAMSAT_SEGMENT_ID }] : undefined });
    let existed = false;
    if (!r.ok && (r.status === 409 || /exist/i.test(JSON.stringify(r.json)))) {
      existed = true;   /* keep who they are; mark the GAMSAT interest and add them to the GAMSAT segment */
      r = await resend('PATCH', '/contacts/' + encodeURIComponent(email), { properties: { plan_interest: tag } });
      if (r.ok && GAMSAT_SEGMENT_ID) {
        const s = await resend('POST', '/contacts/' + encodeURIComponent(email) + '/segments/' + GAMSAT_SEGMENT_ID);
        if (!s.ok) console.warn('[gamsat] segment add failed', s.status, s.json);
      }
    }
    if (!r.ok) {
      console.error('[gamsat] resend error', r.status, r.json);
      return res.status(502).json({ ok: false, error: 'Couldn\'t save that just now. Try again, or email hello@knowhere.me.' });
    }
    return res.json({ ok: true, existed });
  } catch (e) {
    console.error('[gamsat] error', e);
    return res.status(500).json({ ok: false, error: 'Something broke on our side. Email hello@knowhere.me and we\'ll add you.' });
  }
});

// ---------- the handoff (KW:HANDOFF-GOAT, 16 Sep 2026) ----------
// POST /api/handoff { parentEmail, firstName, where, website(honeypot) } → the Goat emails the parent (emails.handoffParent).
// Fixed copy, no free text: the only things a submitter controls are an address and a first name, and the name is
// letters only. Same limiter as the waitlist (8 per 10 min per IP). No list, no unsubscribe — one email per submit.
const NAME_RE = /^[\p{L}][\p{L}'’\- ]{0,23}$/u;
app.post('/api/handoff', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot: pretend
  if (limited(req.ip)) return res.status(429).json({ ok: false, error: 'Slow down — try again in a few minutes.' });
  const parentEmail = clean(b.parentEmail, 160).toLowerCase();
  const firstName = clean(b.firstName, 24);
  const where = clean(b.where, 40).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'site';
  if (!EMAIL_RE.test(parentEmail)) return res.status(400).json({ ok: false, error: 'That email doesn\'t look right.' });
  if (firstName && !NAME_RE.test(firstName)) return res.status(400).json({ ok: false, error: 'Just your first name — letters only.' });
  if (!RESEND_KEY) return res.status(503).json({ ok: false, error: 'Email isn\'t wired up just now. Share the link instead.' });
  try {
    const mail = emails.handoffParent({ parentEmail, kidName: firstName, where });
    const r = await resend('POST', '/emails', { from: mail.from, reply_to: mail.reply_to, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text, tags: [{ name: 'stage', value: 'handoff' }, { name: 'where', value: where }] });
    if (!r.ok) { console.error('[handoff] resend error', r.status, r.json); return res.status(502).json({ ok: false, error: 'Couldn\'t send that just now. Share the link instead.' }); }
    console.log('[handoff] sent → @' + parentEmail.split('@')[1] + ' · from ' + (firstName || '(no name)') + ' · ' + where);
    return res.json({ ok: true });
  } catch (e) {
    console.error('[handoff] error', e);
    return res.status(500).json({ ok: false, error: 'Something broke on our side. Share the link instead.' });
  }
});

// ---------- contact form (talk-to-us.html) ----------
// POST /api/contact  { name, email, who, msg, website(honeypot), source } → emails CONTACT_TO via Resend, reply_to = sender
const CONTACT_TO = process.env.CONTACT_TO || 'hello@knowhere.me';
const WHO = new Set(['a student', 'a parent', 'a teacher', 'none of the above']);
app.post('/api/contact', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot: pretend
  if (limited(req.ip)) return res.status(429).json({ ok: false, error: 'Slow down — try again in a few minutes.' });

  const name = clean(b.name, 120);
  const email = clean(b.email, 160).toLowerCase();
  const who = WHO.has(String(b.who || '').toLowerCase()) ? String(b.who).toLowerCase() : 'unspecified';
  const msg = String(b.msg == null ? '' : b.msg).replace(/[^\S\r\n\t]+/g, ' ').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f<>]/g, '').trim().slice(0, 5000);
  const source = clean(b.source, 120);

  if (!name) return res.status(400).json({ ok: false, error: 'We do need something to call you.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ ok: false, error: 'That email doesn\'t look right.' });
  if (!msg) return res.status(400).json({ ok: false, error: 'The message box is lonely.' });
  if (!RESEND_KEY) return res.status(503).json({ ok: false, error: 'The form isn\'t wired up yet. Email hello@knowhere.me and a human will reply.' });

  const subject = `Talk to us: ${name} (${who})`;
  const text = `Name: ${name}\nEmail: ${email}\nWho: ${who}\nFrom page: ${source || 'talk-to-us'}\nWhen: ${new Date().toISOString()}\n\n${msg}`;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#111"><p><b>${esc(name)}</b> &lt;${esc(email)}&gt; · ${esc(who)}</p><p style="white-space:pre-wrap">${esc(msg)}</p><p style="color:#888;font-size:12px">via ${esc(source || 'talk-to-us')} · reply to this email to answer them</p></div>`;
  try {
    const r = await resend('POST', '/emails', { from: FROM, to: [CONTACT_TO], reply_to: email, subject, text, html });
    if (!r.ok) {
      console.error('[contact] resend error', r.status, r.json);
      return res.status(502).json({ ok: false, error: 'Couldn\'t send that just now. Try again, or email hello@knowhere.me.' });
    }
    return res.json({ ok: true });
  } catch (e) {
    console.error('[contact] error', e);
    return res.status(500).json({ ok: false, error: 'Something broke on our side. Email hello@knowhere.me instead.' });
  }
});

// KNOWHERE:JOIN — knowhere.me/join → the app's join page (call it., piece 4). 302 so the destination can change. Sits BEFORE go-links (its regex would eat /join).
/* KW:TEACH-SITE (13 Oct 2026): the pre-launch waitlist page is retired — teachers claim a seat in the app now, and the page's
   copy still says the app "goes live before the exams". The API under /api/waitlist stays (the app forwards teacher seats to it). */
app.get(['/waitlist', '/waitlist.html'], (req, res) => res.redirect(301, '/for-teachers'));
app.get(['/join', '/join.html'], (req, res) => { res.set('Cache-Control', 'no-store'); const q = req.originalUrl.indexOf('?'); let base = 'https://app.knowhere.me'; try { base = new URL(process.env.APP_URL || base).origin; } catch (e) {} /* join-fix 15 Oct: APP_URL carries /signup for the CTAs; the student door is at the ORIGIN + /join, never under it */ return res.redirect(302, base + '/join' + (q >= 0 ? req.originalUrl.slice(q) : '')); });
// /KNOWHERE:JOIN

// KNOWHERE:GO-LINKS v1 — short links for creator bios (302 so the destination can change). Add a slug here, redeploy, done.
const GO_LINKS = {
  acevce:   'https://knowhere.me/experience-it?utm_source=creator&utm_medium=influencer&utm_campaign=kw-launch-2026&utm_term=stu&utm_content=C1',
  road2med: 'https://knowhere.me/experience-it?utm_source=creator&utm_medium=influencer&utm_campaign=kw-launch-2026&utm_term=stu&utm_content=C2',
  // KW:SHORTLINKS (24 Oct 2026) — Drop 1 teacher links (Jayden ad). Retarget per drop by editing the line; /karen-chem is one more line.
  karen:     '/for-teachers?utm_source=linkedin&utm_medium=organic&utm_campaign=drop1&utm_content=jayden',
  staffroom: '/for-teachers?utm_source=facebook&utm_medium=group&utm_campaign=drop1&utm_content=jayden-still',
  reddit:    '/for-teachers?utm_source=reddit&utm_medium=organic&utm_campaign=drop1&utm_content=jayden-still',
  ig:        '/for-teachers?utm_source=instagram&utm_medium=organic&utm_campaign=drop1&utm_content=seed1-ig',
};
app.get(/^\/([A-Za-z0-9-]+)\/?$/, (req, res, next) => {
  let to = GO_LINKS[req.params[0].toLowerCase()];
  if (!to) return next();
  // KW:SHORTLINKS — a utm_* or ref already on the request wins over the map's value for that key (set, never appended, so no doubles)
  const q = req.originalUrl.indexOf('?');
  if (q >= 0) {
    const u = new URL(to, 'https://knowhere.me');
    for (const [k, v] of new URLSearchParams(req.originalUrl.slice(q + 1))) if (/^utm_/i.test(k) || k === 'ref') u.searchParams.set(k, v);
    to = to.startsWith('/') ? u.pathname + u.search : u.href;
  }
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  return res.redirect(302, to);
});
// /KNOWHERE:GO-LINKS

// KNOWHERE:SEO-REDIRECTS v2 — canonical host + clean URLs (301). www -> apex, /x.html -> /x, /index.html -> / (http->https is Railway's job)
const SEO_PAGES = new Set(["compare", "experience-it", "for-parents", "for-teachers", "for-your-it-team", "gamsat", "gamsat-free", "gamsat-free-amino-acids", "gamsat-free-cardiac", "gamsat-free-chirality", "gamsat-free-enzymes", "gamsat-free-estimating", "gamsat-free-eye", "gamsat-free-flow", "gamsat-free-gases", "gamsat-free-log-scales", "gamsat-free-membrane", "gamsat-free-ohm", "gamsat-free-oxygen", "gamsat-free-prefixes", "gamsat-free-pressure", "gamsat-free-sn1-sn2", "gamsat-free-variation", "how-it-works", "know-us", "mission", "press", "pricing", "privacy", "talk-to-us", "teacher-terms", "terms", "waitlist"]);
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const host = String(req.headers.host || '').toLowerCase();
  // know.here (Cat's short domain, 18 Nov 2026): every path 301s to the same path on knowhere.me
  if (host === 'know.here' || host === 'www.know.here') return res.redirect(301, 'https://knowhere.me' + req.originalUrl);
  if (host !== 'knowhere.me' && host !== 'www.knowhere.me') {
    // localhost / Railway preview host: serve as-is, but keep it out of the index
    res.set('X-Robots-Tag', 'noindex');
    return next();
  }
  let p = req.path, changed = false;
  if (host === 'www.knowhere.me') changed = true;
  const m = p.match(/^\/([A-Za-z0-9-]+)(\.html)?\/?$/i);
  const slug = m ? m[1].toLowerCase() : null;
  if (p === '/index.html' || p === '/index' || p === '/index/') { p = '/'; changed = true; }
  else if (slug && SEO_PAGES.has(slug) && p !== '/' + slug) { p = '/' + slug; changed = true; }
  if (!changed) return next();
  const q = req.originalUrl.indexOf('?');
  return res.redirect(301, 'https://knowhere.me' + p + (q >= 0 ? req.originalUrl.slice(q) : ''));
});
// /KNOWHERE:SEO-REDIRECTS

// KNOWHERE:LOST-QUERY v1 — repair a link that lost its "?" (10 Oct 2026)
// A creator link in the wild points at /experience-itutm_source=creator&utm_medium=influencer&... with no
// question mark, so the whole query string arrives as part of the PATH: the visitor got 404.html instead of
// the page, and because Umami reads utm from the query string the visit was invisible to every utm report.
// One real visit on 9 Oct 2026. Deliberately narrow — the run-on text must begin with a utm_ key AND the
// slug must be a real page — so nothing else can fall into it. Relative redirect, so it works on localhost
// and Railway preview hosts too; the canonical-host rule above tidies www on the follow-up request.
// Note: creator bios should use the GO_LINKS short links (/acevce, /road2med) — they have no "?" to lose.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const m = req.path.match(/^\/([A-Za-z0-9-]+?)[?&]?(utm_[A-Za-z0-9_]*=.*)$/i);
  if (!m) return next();
  const slug = m[1].toLowerCase();
  if (!SEO_PAGES.has(slug)) return next();
  const cut = req.originalUrl.indexOf('?');
  const tail = cut >= 0 ? req.originalUrl.slice(cut + 1) : '';
  console.log('[lost-query] repaired ' + req.path.slice(0, 120));
  res.set('Cache-Control', 'no-store');
  return res.redirect(301, '/' + slug + '?' + m[2] + (tail ? '&' + tail : ''));
});
// /KNOWHERE:LOST-QUERY

// ---------- static site ----------
app.use((req, res, next) => {
  // never serve backups, patch scripts, the app prototype or server files
  const p = req.path;
  // KW:SCRIPTS 17 Sep 2026 — build and server-side scripts were fetchable at the root (build-concept-pages.mjs,
  // emails.js, ...). Blocked by extension (.mjs/.py) and by name. The client scripts the pages actually load —
  // knowhere-*.js, press-goat.js, support.js, vendor-resources.js — are untouched, as is anything in a subfolder.
  const blocked = /\.bak/i.test(p)
    || /\.(sh|md|json|mjs|py)$/i.test(p)
    || /^\/(server\.js|emails\.js|unsub-page\.js|send-launch\.js|knowhere\.html|\.git|_)/i.test(p)
    || /^\/(build|nominate|setup|apply|patch|defuse|add|audit|wire)-[^\/]*\.js$/i.test(p);
  if (blocked) return res.status(404).end();
  next();
});
app.use(express.static(__dirname, { extensions: ['html'], maxAge: '1h', setHeaders(res, p) {
  if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
}}));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '404.html')));

if (require.main === module) app.listen(PORT, () => { console.log('knowhere.me listening on ' + PORT); seedStats(); });
module.exports = { resend, seedStats, contacts, stats };
