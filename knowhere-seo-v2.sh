#!/usr/bin/env bash
# KW:SEO-SUBJECTS 14 Sep 2026 — subject claims say 15 HSC / 16 VCE, not an all-subjects claim (LAUNCH-NUMBERS.md)
# knowhere-seo-v2.sh — SEO-HEAD v2 (titles, metas, JSON-LD, lang) + clean URLs (301s) for knowhere.me
#
#   bash knowhere-seo-v2.sh --dry-run    # shows what would change, writes nothing
#   bash knowhere-seo-v2.sh              # applies. Backups -> _seo-backup-<ts>/ (gitignored, not served)
#
# Run from the knowhere-website repo root. Idempotent: running twice changes nothing the second time.
# Rollback: cp _seo-backup-<ts>/* .
set -euo pipefail
[ -f index.html ] && [ -f server.js ] && [ -f sitemap.xml ] || { echo "run this from the knowhere-website repo root"; exit 1; }
command -v python3 >/dev/null || { echo "python3 required"; exit 1; }
command -v node    >/dev/null || { echo "node required"; exit 1; }
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1
TMP="$(mktemp -t kwseo.XXXXXX)"; trap 'rm -f "$TMP"' EXIT
cat > "$TMP" <<'PYEOF'
# knowhere.me — SEO-HEAD v2 + clean URLs patch
# Run from the knowhere-website repo root. Idempotent. Backs up to _seo-backup-<ts>/ (underscore paths are
# already blocked from static serving in server.js).
import os, re, sys, json, glob, shutil, datetime

ROOT = os.getcwd()
DRY = os.environ.get("KW_DRY") == "1"
TS = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
BACKUP = os.path.join(ROOT, f"_seo-backup-{TS}")
SITE = "https://knowhere.me"
TODAY = datetime.date.today().isoformat()

# ---- fill these in when you have them (Organization.sameAs — LinkedIn, Instagram, TikTok, YouTube, Product Hunt, Crunchbase) ----
SAME_AS = [
  "https://www.linkedin.com/company/knowhere-me",
  "https://www.producthunt.com/products/knowhere-5",
  "https://www.instagram.com/knowheregoat",
  "https://www.wikidata.org/wiki/Q141774084",
]  # KW:SAME_AS 16 Sep 2026 — entity anchors (SEO-PLAN-11SEP §4). Wikidata Q141774084 added 19 Oct. Add TikTok/YouTube here when they exist.

# ------------------------------------------------------------------ page copy
# path = clean URL. title <= 60 chars, desc <= 160 chars (warned, not fatal).
PAGES = {
 "index.html": dict(path="/", kind="home",
   title="knowhere — Year 11 and 12 study built for your brain (HSC & VCE)",
   desc="Year 11 and 12 study, rebuilt around you. 15 HSC and 16 VCE subjects as living, interactive concepts, shaped to what motivates you and how you're wired. 7 days free.",
   og_title="You memorised it. Then the exam reworded the question. Cooked.",
   og_desc="Not if you know how it works. Then the exam can reword it all it likes. knowhere turns Year 11 and 12 into living concepts you poke until it lands.",
   name="Home"),
 "how-it-works.html": dict(path="/how-it-works", kind="page",
   title="How knowhere works — personalised HSC & VCE study",
   desc="Nine motivational types, a neurology layer, four modes. How knowhere rebuilds every HSC and VCE concept for one brain: yours. See the three models.",
   name="How it works"),
 "experience-it.html": dict(path="/experience-it", kind="page",
   title="Try knowhere — real HSC & VCE concepts, reframed for you",
   desc="No trailer. Real HSC and VCE concepts from knowhere, a lens switcher that reframes them for different brains, and a quiz that rebuilds itself to fit yours.",
   og_title="You've read about it. Now move it.",
   name="Experience it"),
 "pricing.html": dict(path="/pricing", kind="pricing",
   title="knowhere pricing — HSC & VCE study, A$99 a term",
   desc="One plan, everything in it: A$39 a month, A$99 a term or A$299 a year. 15 HSC and 16 VCE subjects, no per-topic fees. Seven days free, AUD, cancel anytime.",
   name="Pricing"),
 "for-parents.html": dict(path="/for-parents", kind="faq",
   title="knowhere for parents — Year 11 and 12 study help that fits your kid",
   desc="Year 11 and 12 study built around how your kid actually learns, mapped to the HSC and VCE curriculum, with a parent dashboard so you can stop asking how study's going.",
   og_title="An hour of tutoring a week is plenty of money and nowhere near enough help.",
   og_desc="And nobody signed up to be the study police. knowhere turns Year 11 and 12 into living concepts they play with until it lands.",
   name="For parents",
   faq=[
    ("Does knowhere follow the actual HSC and VCE curriculum?",
     "Yes — every concept maps to the official study design your child is examined on. No busywork, no filler content padding out a subscription."),
    ("What happens to my child's data?",
     "It is handled under the Australian Privacy Act 1988. Your child's learning data is used to personalise their learning — not sold, not shared for advertising. The full policy is available before you sign anything."),
    ("Does knowhere replace school or a tutor?",
     "It works alongside school — the explain-it-again, explain-it-differently layer school can't provide for thirty students at once. A month of knowhere costs less than one hour with a tutor, and the two don't fight: plenty of families will want both."),
    ("What does it cost to try?",
     "Nothing today. Free for a week, then A$39 a month, A$99 a term or A$299 a year — founding rate A$29 / A$79 / A$249 for the first 50. Yours forever. Founding rate: the first 50 student plans, or until Fri 9 April 2027, whichever comes first. It stays yours while your plan stays active. Term and year plans land on the first day of term: sign up mid-term and you only ever pay for the weeks ahead of you. Cancel any time in the free week and you are not charged. If it doesn't click, it costs you a week."),  # subs-v2 round 4 (16 Oct) — keep in step with for-parents.html
   ]),
 "for-teachers.html": dict(path="/for-teachers", kind="faq",   # KW:TEACH-V2 (5 Nov 2026): the v2 hero; FAQ = the page's four, word for word
   title="HSC & VCE lessons for teachers — knowhere · teach it.",   # KW:GAMSAT-SEO 18 Nov: a title people search for; the hero line stays on the page and in og_title
   desc="knowhere turns dry HSC and VCE concepts into live models the room has to poke, call and argue over before the reveal. No leaderboards, no logins.",
   og_title="You can't learn it for them. You're still the one who answers for it.",
   og_desc="So stop reading the room. Run it. Founding teachers: free until 9 April. No card.",
   name="For teachers",
   faq=[
    ("Does it follow the actual study design?",
     "Yes. Every concept maps to the VCAA study design and the NESA syllabus, unit by unit. Where something is examinable in one state and not the other, it says so on the page."),
    ("Do my students need accounts?",
     "No. Put a concept on the projector, or send the class a share link. It opens in any browser, no login. A student’s own study plan at home is a separate thing, entirely their call, never bundled into yours."),
    ("How much do I have to prepare?",
     "The deck is built: the model, a call it. round, the takeaway and tonight’s homeplay. Change any word by clicking it, add your own slide, or ask for the concept shown your way. Then walk in and teach."),
    ("Will it work on the school network?",   # KW:TEACH-SITE
     "It’s a normal website. Nothing to install, on the projector laptop or theirs. Some school filters haven’t categorised knowhere yet, so here’s the one-page note for your IT team: the handful of domains to allow, and why."),
   ]),
 "compare.html": dict(path="/compare", kind="faq",
   title="knowhere vs Atomi vs Edrolo vs a tutor — honest comparison",
   desc="Year 12 study options compared for HSC and VCE parents: knowhere, Atomi, Edrolo and private tutoring. What each is, what it costs in 2026, and who it suits.",
   name="Compare",
   faq=[
    ("Is knowhere a replacement for Atomi or Edrolo?",
     "For some families, yes: 15 HSC and 16 VCE subjects are included on every knowhere plan, and it is cheaper. For others it is the layer underneath: Atomi or Edrolo for the lesson, knowhere for the moment the lesson didn't land."),
    ("Can I use knowhere alongside a tutor?",
     "Yes. A tutor for the one brutal subject, knowhere for all of them. The tutor gets a kid who arrives already knowing which bit didn't land."),
    ("Which is cheapest for a full Year 12 load?",
     "knowhere: A$276–468 a year covers 15 HSC and 16 VCE subjects. Atomi is A$470–720 a year, Edrolo roughly A$720–750 for five subjects, and one private tutor for one subject is around A$3,000 a year. Prices as at 11 September 2026; confirm on each provider's site before paying."),
    ("Does knowhere have video lessons?",
     "No. Every concept is an interactive model available in four modes: see it, hear it, try it, or talk it through. If a video lecture is what your kid needs, Atomi or Edrolo do that well."),
    ("Is knowhere aligned to the actual HSC and VCE curriculum?",
     "Yes. Every concept maps to the NESA syllabus or VCAA study design your kid is examined on. Content that is examinable in one state and not the other is badged, not hidden."),
    ("What happens after the free week?",
     "Nothing is charged today. The first payment is 7 days later; cancel any time before then and you pay nothing. Monthly plans have no lock-in."),
   ]),
 "mission.html": dict(path="/mission", kind="about",
   title="Our mission — learn how you learn | knowhere",
   desc="Nobody's scared of the subject — they've never been shown how they learn. knowhere is Year 11 and 12 study that teaches you your own method, so you can learn anything.",
   name="Mission"),
 "know-us.html": dict(path="/know-us", kind="about",
   title="Know us — the humans behind knowhere, the Year 11 and 12 study app",
   desc="We're not an edtech company — we're a human intelligence company. Meet the small, opinionated crew behind knowhere, built in Australia for HSC and VCE students.",
   name="Know us"),
 "press.html": dict(path="/press", kind="press",
   title="Press kit — knowhere, Year 11 and 12 study built for your brain",
   desc="Press kit for knowhere — the Australian Year 11 and 12 (HSC and VCE) study app built for your brain. Fast facts, founder bio, boilerplate, images and contact.",
   og_desc="Fast facts, founder bio, images and contact for journalists and podcasters.",
   name="Press"),
 "talk-to-us.html": dict(path="/talk-to-us", kind="contact",
   title="Talk to us — contact knowhere (we actually read these)",
   desc="Say hi to knowhere. Questions about Year 11 and 12 study, HSC and VCE subjects, pricing, press or partnerships — send a message and a human replies.",
   name="Talk to us"),
 "privacy.html": dict(path="/privacy", kind="legal",
   title="Privacy policy — knowhere",
   desc="How knowhere collects, uses and protects student and parent data under the Australian Privacy Act 1988. What we collect, what we don't, and your rights.",
   name="Privacy"),
 "teacher-terms.html": dict(path="/teacher-terms", kind="legal", title="Teacher terms of use — knowhere · teach it.", desc="The terms for knowhere · teach it.: the founding term, what happens after it, share links and homeplay, your slides and knowscapes, and acceptable use in the classroom.", name="Teacher terms"),   # KW:TEACH-TERMS
 "terms.html": dict(path="/terms", kind="legal",
   title="Terms of use — knowhere",
   desc="The terms for using knowhere: accounts, parent and student access, free trial, subscriptions, billing, refunds, AI-generated content and acceptable use.",
   name="Terms"),
 "for-your-it-team.html": dict(path="/for-your-it-team", kind="noindex", title="knowhere · teach it. — a note for your IT team", desc="What knowhere needs from a school network: nothing installed, a handful of domains allowed, filed under Education.", name="For your IT team"),   # KW:TEACH-SITE
 "waitlist.html": dict(path="/waitlist", kind="noindex",
   title="Hold a seat — knowhere",
   desc="Founding teacher seats and early access for knowhere, the Year 11 and 12 study app for HSC and VCE.",
   name="Waitlist"),
 "gamsat.html": dict(path="/gamsat", kind="ext",   # KW:GAMSAT-SEO 18 Nov 2026 — this page's head and JSON-LD are OWNED by build-gamsat-page.mjs
   # (its own og image, and a gate that bans the school words). It is listed here ONLY so its sitemap row, its clean-URL 301
   # and link rewriting survive every regen — before this, a regen silently dropped /gamsat from the sitemap. Never head-patched.
   title="GAMSAT Section 3, as things you can move — knowhere",
   desc="(owned by build-gamsat-page.mjs)",
   name="GAMSAT"),
 "gamsat-free.html": dict(path="/gamsat-free", kind="ext",   # KW:GAMSAT-FREE 22 Nov 2026 — the free models (sixteen from 7 Dec); owned by build-gamsat-page.mjs like /gamsat
   title="Sixteen free GAMSAT Section 3 models — knowhere",
   desc="(owned by build-gamsat-page.mjs)",
   name="GAMSAT free models"),
   # KW:GAMSAT-FREE-MODELS 3 Dec 2026 — one page per free model, /gamsat-free-<k>; owned by build-gamsat-page.mjs (ext: sitemap row + clean URL only)
 "gamsat-free-cardiac.html": dict(path="/gamsat-free-cardiac", kind="ext", title="The cardiac cycle and blood pressure, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: cardiac"),
 "gamsat-free-oxygen.html": dict(path="/gamsat-free-oxygen", kind="ext", title="The oxygen–haemoglobin curve, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: oxygen"),
 "gamsat-free-membrane.html": dict(path="/gamsat-free-membrane", kind="ext", title="The resting membrane potential, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: membrane"),
 "gamsat-free-enzymes.html": dict(path="/gamsat-free-enzymes", kind="ext", title="Enzyme kinetics: Vmax and Km, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: enzymes"),
 "gamsat-free-gases.html": dict(path="/gamsat-free-gases", kind="ext", title="Partial pressures in a gas mixture, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: gases"),
 "gamsat-free-amino-acids.html": dict(path="/gamsat-free-amino-acids", kind="ext", title="Amino acid charge and pKa, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: amino-acids"),
 "gamsat-free-sn1-sn2.html": dict(path="/gamsat-free-sn1-sn2", kind="ext", title="SN1 and SN2 reactions, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: sn1-sn2"),
 "gamsat-free-chirality.html": dict(path="/gamsat-free-chirality", kind="ext", title="Chirality and R/S naming, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: chirality"),
 "gamsat-free-ohm.html": dict(path="/gamsat-free-ohm", kind="ext", title="Ohm’s law and resistance, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: ohm"),
 "gamsat-free-pressure.html": dict(path="/gamsat-free-pressure", kind="ext", title="Pressure and depth in a fluid, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: pressure"),
 "gamsat-free-flow.html": dict(path="/gamsat-free-flow", kind="ext", title="Flow through a tube and the r⁴ rule, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: flow"),
 "gamsat-free-eye.html": dict(path="/gamsat-free-eye", kind="ext", title="How the eye focuses, and glasses, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: eye"),
 "gamsat-free-estimating.html": dict(path="/gamsat-free-estimating", kind="ext", title="Estimating to check your answer, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: estimating"),
 "gamsat-free-log-scales.html": dict(path="/gamsat-free-log-scales", kind="ext", title="Log scales and orders of magnitude, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: log-scales"),
 "gamsat-free-variation.html": dict(path="/gamsat-free-variation", kind="ext", title="Direct and inverse variation, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: variation"),
 "gamsat-free-prefixes.html": dict(path="/gamsat-free-prefixes", kind="ext", title="Scientific notation and metric prefixes, as a model you can move — GAMSAT · knowhere", desc="(owned by build-gamsat-page.mjs)", name="GAMSAT free model: prefixes"),
 "404.html": dict(path=None, kind="404",
   title="404 — knowhere",
   desc="That page is nowhere. knowhere is here.",
   name="404"),
}

CLEAN = {f: v["path"] for f, v in PAGES.items() if v["path"]}   # 'pricing.html' -> '/pricing'

# ------------------------------------------------------------------ schema builders
def org():
    o = {"@type":"Organization","@id":SITE+"/#org","name":"knowhere",
         "alternateName":["knowhere.me","knowhere study app"],
         "legalName":"Gigantor Studios Pty Ltd","url":SITE+"/",
         "logo":{"@type":"ImageObject","url":SITE+"/og-image.png","width":1200,"height":630},
         "description":"knowhere is an Australian personalised study app for Year 11 and 12 students doing the HSC (NSW) and VCE (Victoria). Every concept in 15 HSC and 16 VCE subjects is rebuilt for the way each learner thinks — motivation, neurology and mode — instead of teaching everyone the same way. Teachers get the same concepts as ready-built lessons to run with a class (knowhere · teach it.), and adults sitting the GAMSAT get the Section 3 science the same way.",
         "disambiguatingDescription":"Australian education technology product for HSC and VCE students, made by Gigantor Studios Pty Ltd. Not affiliated with NESA or VCAA.",
         "foundingDate":"2026","founder":{"@id":SITE+"/#founder"},
         "email":"hello@knowhere.me",
         "address":{"@type":"PostalAddress","addressRegion":"NSW","addressCountry":"AU"},
         "areaServed":{"@type":"Country","name":"Australia"},
         "knowsAbout":["HSC","VCE","GAMSAT Section 3","Year 11 and 12 study","personalised learning","interactive lessons for teachers","neurodivergent learners","ADHD study strategies","dyslexia","autism"]}
    if SAME_AS: o["sameAs"] = SAME_AS
    return o

def founder():
    return {"@type":"Person","@id":SITE+"/#founder","name":"Cat Ryan","jobTitle":"Founder",
            "worksFor":{"@id":SITE+"/#org"},"url":SITE+"/know-us","image":SITE+"/Press/cat-ryan.jpg",
            "description":"Founder of knowhere. Senior service designer and AI experience architect with 22+ years in experience design across financial services, higher education and government.",
            "nationality":{"@type":"Country","name":"Australia"}}

def website():
    return {"@type":"WebSite","@id":SITE+"/#site","url":SITE+"/","name":"knowhere",
            "alternateName":"knowhere.me","inLanguage":"en-AU","publisher":{"@id":SITE+"/#org"}}

def app(full=False):
    a = {"@type":"SoftwareApplication","@id":SITE+"/#app","name":"knowhere",
         "applicationCategory":"EducationalApplication","applicationSubCategory":"Study app",
         "operatingSystem":"Web","url":SITE+"/","inLanguage":"en-AU","isAccessibleForFree":False,
         "description":"Personalised Year 11 and 12 study for HSC and VCE. 15 HSC and 16 VCE subjects as living, interactive concepts, reframed for each learner's motivation, neurology and mode. Seven-day free trial.",
         "audience":[{"@type":"EducationalAudience","educationalRole":"student","audienceType":"Year 11 and 12 students (HSC and VCE) and their parents"},
                     {"@type":"EducationalAudience","educationalRole":"teacher","audienceType":"Year 11 and 12 teachers (HSC and VCE)"}],   # KW:GAMSAT-SEO 18 Nov: teachers are an audience, not a footnote
         "educationalLevel":"Year 11 and 12","countriesSupported":"AU","publisher":{"@id":SITE+"/#org"},
         "offers":{"@type":"AggregateOffer","priceCurrency":"AUD","lowPrice":"39","highPrice":"299","offerCount":3,
                   "url":SITE+"/pricing","eligibleRegion":{"@type":"Country","name":"Australia"}}}
    if full:
        # subs-v2 (15 Oct 2026): ONE plan, three billing periods. Founding rate (29 / 79 / 249 until 9 Apr 2027) is a
        # promotion, not a second offer — the list prices are the offers. Core / Pro / Max and the 2026 pass are gone.
        DESC = "knowhere — everything: 15 HSC and 16 VCE subjects, Knowscapes, Unstuck, 30 custom concepts a month, Gap Map, flashcards, exam-style questions, the parent dashboard."
        plans = [("Monthly","39","P1M"),("A term","99","P3M"),("A year","299","P1Y")]
        a["offers"]["offers"] = [{"@type":"Offer","name":"knowhere — "+p,"description":DESC,"price":m,"priceCurrency":"AUD","url":SITE+"/pricing",
                                   "availability":"https://schema.org/InStock",
                                   "priceSpecification":[{"@type":"UnitPriceSpecification","price":m,"priceCurrency":"AUD","billingDuration":dur,"name":p}]}
                                  for p,m,dur in plans]
        a["featureList"] = ["15 HSC and 16 VCE subjects on every plan","Knowscapes — interactive visual concept experiences",
                            "Nine motivational types, a neurology layer and four modes","Flashcards that build themselves",
                            "Exam-style questions generated fresh every time","Concept and topic progress tracking",
                            "Unstuck — a different explanation on demand","Gap Map","30 custom concepts a month","Parent dashboard"]
    return a

PAGE_DATES = {}   # fname -> dateModified actually used (feeds the sitemap)

def webpage(url, title, desc, typ="WebPage", crumb=None, date=None):
    w = {"@type":typ,"@id":url+"#webpage","url":url,"name":title,"description":desc,"inLanguage":"en-AU",
         "isPartOf":{"@id":SITE+"/#site"},"about":{"@id":SITE+"/#org"},"dateModified":date or TODAY}
    if crumb: w["breadcrumb"] = {"@id":url+"#breadcrumb"}
    return w

def breadcrumb(url, name):
    return {"@type":"BreadcrumbList","@id":url+"#breadcrumb","itemListElement":[
        {"@type":"ListItem","position":1,"name":"knowhere","item":SITE+"/"},
        {"@type":"ListItem","position":2,"name":name,"item":url}]}

def faqpage(url, qa):
    return {"@type":"FAQPage","@id":url+"#faq","mainEntity":[
        {"@type":"Question","name":q,"acceptedAnswer":{"@type":"Answer","text":a}} for q,a in qa]}

def graph_for(fname, p, date=None):
    url = SITE + (p["path"] if p["path"] != "/" else "/")
    g = [org(), founder(), website()]
    k = p["kind"]
    if k == "home":
        g += [app(), webpage(url, p["title"], p["desc"], date=date)]
    elif k == "pricing":
        g += [app(full=True), webpage(url, p["title"], p["desc"], crumb=True, date=date), breadcrumb(url, p["name"])]
    elif k == "faq":
        g += [webpage(url, p["title"], p["desc"], crumb=True, date=date), breadcrumb(url, p["name"]), faqpage(url, p["faq"])]
    elif k == "about":
        g += [webpage(url, p["title"], p["desc"], "AboutPage", crumb=True, date=date), breadcrumb(url, p["name"])]
    elif k == "contact":
        g += [webpage(url, p["title"], p["desc"], "ContactPage", crumb=True, date=date), breadcrumb(url, p["name"])]
    elif k == "press":
        g += [webpage(url, p["title"], p["desc"], crumb=True, date=date), breadcrumb(url, p["name"])]
    elif k in ("page","legal"):
        g += [webpage(url, p["title"], p["desc"], crumb=True, date=date), breadcrumb(url, p["name"])]
    else:
        return None
    return {"@context":"https://schema.org","@graph":g}

# ------------------------------------------------------------------ head builder
def esc(s):
    return s.replace("&","&amp;").replace('"',"&quot;").replace("'","&#39;")

def head_block(fname, p, date=None):
    lines = ["<!-- KNOWHERE:SEO-HEAD v2 -->"]
    lines.append(f"<title>{esc(p['title'])}</title>")
    lines.append(f'<meta name="description" content="{esc(p["desc"])}">')
    if p["path"]:
        url = SITE + p["path"]
        lines.append(f'<link rel="canonical" href="{url}">')
    if p["kind"] in ("noindex","404"):
        lines.append('<meta name="robots" content="noindex,follow">')
    else:
        lines.append('<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">')
    lines.append('<meta name="theme-color" content="#070708">')
    lines.append('<link rel="icon" href="/favicon.svg" type="image/svg+xml">')
    lines.append('<link rel="icon" href="/favicon.ico" sizes="32x32">')            # KW:ICONS 16 Sep 2026 — added to the site 12 Sep;
    lines.append('<link rel="apple-touch-icon" href="/apple-touch-icon.png">')     # the regen stripped them until they lived here
    if p["path"]:
        ogt = p.get("og_title", p["title"]); ogd = p.get("og_desc", p["desc"])
        lines += ['<meta property="og:type" content="website">',
                  '<meta property="og:site_name" content="knowhere">',
                  f'<meta property="og:url" content="{url}">',
                  f'<meta property="og:title" content="{esc(ogt)}">',
                  f'<meta property="og:description" content="{esc(ogd)}">',
                  f'<meta property="og:image" content="{SITE}/og-image.png">',
                  '<meta property="og:image:width" content="1200">',
                  '<meta property="og:image:height" content="630">',
                  '<meta property="og:image:alt" content="knowhere — Year 11 and 12 study built for your brain">',
                  '<meta property="og:locale" content="en_AU">',
                  '<meta name="twitter:card" content="summary_large_image">',
                  f'<meta name="twitter:title" content="{esc(ogt)}">',
                  f'<meta name="twitter:description" content="{esc(ogd)}">',
                  f'<meta name="twitter:image" content="{SITE}/og-image.png">']
        g = graph_for(fname, p, date)
        if g:
            lines.append('<script type="application/ld+json">')
            lines.append(json.dumps(g, ensure_ascii=False, separators=(",",":")))
            lines.append('</script>')
    lines.append("<!-- /KNOWHERE:SEO-HEAD -->")
    return "\n".join(lines)

# ------------------------------------------------------------------ patching
def backup(path):
    if DRY: return
    os.makedirs(BACKUP, exist_ok=True)
    shutil.copy2(path, os.path.join(BACKUP, os.path.basename(path)))

def save(path, content):
    backup(path)
    if not DRY:
        open(path, "w", encoding="utf-8").write(content)

HEAD_RE = re.compile(r"(<head>)(.*?)(</head>)", re.S | re.I)
STRIP_HEAD = [
    re.compile(r"<!-- KNOWHERE:SEO-HEAD v\d+ -->.*?<!-- /KNOWHERE:SEO-HEAD -->\n?", re.S),
    re.compile(r"[ \t]*<title>.*?</title>[ \t]*\n?", re.S | re.I),
    re.compile(r'[ \t]*<meta\s+name="description"[^>]*>[ \t]*\n?', re.I),
    re.compile(r'[ \t]*<meta\s+name="robots"[^>]*>[ \t]*\n?', re.I),
    re.compile(r'[ \t]*<meta\s+name="theme-color"[^>]*>[ \t]*\n?', re.I),
    re.compile(r'[ \t]*<link\s+rel="canonical"[^>]*>[ \t]*\n?', re.I),
    re.compile(r'[ \t]*<link\s+rel="icon"[^>]*>[ \t]*\n?', re.I),
    re.compile(r'[ \t]*<meta\s+property="og:[^"]*"[^>]*>[ \t]*\n?', re.I),
    re.compile(r'[ \t]*<meta\s+name="twitter:[^"]*"[^>]*>[ \t]*\n?', re.I),
]
VIEWPORT_RE = re.compile(r'(<meta\s+name="viewport"[^>]*>)', re.I)
HTML_TAG_RE = re.compile(r"<html(\s[^>]*)?>", re.I)

def rewrite_links(s):
    # href="pricing.html" | href="./pricing.html" | href="/pricing.html" (+ optional #anchor)  ->  href="/pricing"
    def sub(m):
        f = m.group(2) + ".html"
        if f not in CLEAN: return m.group(0)
        return f'href="{CLEAN[f]}{m.group(3) or ""}"'
    s = re.sub(r'href="(\./|/)?([a-z0-9-]+)\.html(#[A-Za-z0-9_-]+)?"', sub, s)
    # absolute https://knowhere.me/x.html -> https://knowhere.me/x
    def sub2(m):
        f = m.group(1) + ".html"
        return SITE + CLEAN[f] if f in CLEAN else m.group(0)
    s = re.sub(r'https://knowhere\.me/([a-z0-9-]+)\.html', sub2, s)
    return s

def patch_page(fname, p):
    path = os.path.join(ROOT, fname)
    src = open(path, encoding="utf-8").read()
    orig = src
    m = HEAD_RE.search(src)
    assert m, f"{fname}: no <head>"
    head = m.group(2)
    # keep the previous dateModified unless something outside the SEO block actually changes this run
    prev = re.search(r'"dateModified":"(\d{4}-\d{2}-\d{2})"', head)
    old_rest = STRIP_HEAD[0].sub("", src)
    old_rest = HTML_TAG_RE.sub('<html lang="en-AU">', old_rest, count=1)
    new_rest = rewrite_links(old_rest)
    date = prev.group(1) if (prev and new_rest == old_rest) else TODAY
    PAGE_DATES[fname] = date
    for rx in STRIP_HEAD:
        head = rx.sub("", head)
    block = head_block(fname, p, date)
    vm = VIEWPORT_RE.search(head)
    if vm:
        head = head[:vm.end()] + "\n" + block + head[vm.end():]
    else:
        head = "\n" + block + head
    src = src[:m.start(2)] + head + src[m.end(2):]
    # lang
    src, n = HTML_TAG_RE.subn('<html lang="en-AU">', src, count=1)
    assert n == 1, f"{fname}: <html> tag not found"
    src = rewrite_links(src)
    if src != orig:
        save(path, src)
    return src != orig

def patch_js(fname):
    path = os.path.join(ROOT, fname)
    if not os.path.exists(path): return False
    src = open(path, encoding="utf-8").read()
    out = rewrite_links(src)
    if out != src:
        save(path, out)
    return out != src

# JS logic that assumed .html paths — exact-anchor replacements, each asserted to occur once (or already applied)
JS_LOGIC = {
  "knowhere-mobile-menu.js": [
    ('var here = (location.pathname.split("/").pop() || "index.html");',
     'var here = "/" + location.pathname.replace(/^\\/+|\\/+$/g, "").replace(/\\.html$/, ""); if (here === "/index") here = "/";'),
    ('if (a.getAttribute("href") === here) {',
     'var h = (a.getAttribute("href") || "").replace(/^\\.\\//, "").replace(/\\.html$/, ""); if (h === "" || h === "index") h = "/"; else if (h.charAt(0) !== "/") h = "/" + h;\n        if (h === here) {'),
  ],
  "knowhere-waitlist.js": [
    ('a[href$="pricing.html"],', 'a[href$="pricing.html"],a[href$="/pricing"],'),
    ('<a href=\\"privacy.html\\">privacy</a>', '<a href=\\"/privacy\\">privacy</a>'),
    ("'https://knowhere.me/waitlist.html'", "'https://knowhere.me/waitlist'"),
    ("href: 'experience-it.html'", "href: '/experience-it'"),
  ],
  # knowhere-goat-card.js: removed 16 Sep 2026 — its ctaHref moved to app.knowhere.me/signup on 14 Sep, so the
  # pricing.html anchor no longer exists in either form and the assert below killed every run (booby trap).
}

# Wiring for /compare — exact anchors, each asserted once (or already applied)
WIRE_EDITS = {
  # for-parents / pricing compare links were wired 11 Sep and are committed; copy on those pages is now owned by
  # knowhere-copy-12sep.sh, so this script no longer touches their body text.
  "knowhere-footer.js": [
    ("'<a class=\"kfn-link\" href=\"/know-us\">know us</a>' +",
     "'<a class=\"kfn-link\" href=\"/compare\">compare</a>' +\n                '<a class=\"kfn-link\" href=\"/know-us\">know us</a>' +"),
  ],
}

def patch_wiring():
    changed = []
    for fname, pairs in WIRE_EDITS.items():
        path = os.path.join(ROOT, fname)
        if not os.path.exists(path): print(f"  skip {fname} (not in repo)"); continue
        src = open(path, encoding="utf-8").read(); out = src
        hit = False
        for old, new in pairs:
            if new in out or (fname == "knowhere-footer.js" and 'href="/compare"' in out): hit = True; continue  # KW 19 Oct: compare already wired (re-indented)
            if old in out:
                assert out.count(old) == 1, f"{fname}: anchor not unique: {old[:50]!r}"
                out = out.replace(old, new, 1); hit = True
        assert hit, f"{fname}: no wiring anchor matched"
        if out != src:
            save(path, out); changed.append(fname)
    # footer cache-bust: v=20 -> v=21 on every root html
    for path in sorted(glob.glob(os.path.join(ROOT, "*.html"))):
        src = open(path, encoding="utf-8").read()
        out = src.replace("knowhere-footer.js?v=20", "knowhere-footer.js?v=21")
        if out != src:
            save(path, out); changed.append(os.path.basename(path) + " (footer v21)")
    return changed

def patch_js_logic():
    changed = []
    for fname, pairs in JS_LOGIC.items():
        path = os.path.join(ROOT, fname)
        if not os.path.exists(path): print(f"  skip {fname} (not in repo)"); continue
        src = open(path, encoding="utf-8").read(); out = src
        for old, new in pairs:
            if new in out: continue          # already applied
            assert out.count(old) == 1, f"{fname}: anchor not found exactly once: {old[:60]!r}"
            out = out.replace(old, new, 1)
        if out != src:
            save(path, out); changed.append(fname)
    return changed

SERVER_MARK = "// KNOWHERE:SEO-REDIRECTS v2"
SERVER_ANCHOR = "// ---------- static site ----------"
SERVER_SNIPPET = SERVER_MARK + r""" — canonical host + clean URLs (301). www -> apex, /x.html -> /x, /index.html -> / (http->https is Railway's job)
const SEO_PAGES = new Set(%s);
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

""" % json.dumps(sorted(v.lstrip("/") for v in CLEAN.values() if v != "/"))

def patch_server():
    path = os.path.join(ROOT, "server.js")
    src = open(path, encoding="utf-8").read()
    if SERVER_MARK in src:
        # already patched: refresh the page set only (new pages such as /compare)
        want = "const SEO_PAGES = new Set(%s);" % json.dumps(sorted(v.lstrip("/") for v in CLEAN.values() if v != "/"))
        cur = re.findall(r"const SEO_PAGES = new Set\(.*?\);", src)
        assert len(cur) == 1, "server.js: SEO_PAGES not found exactly once"
        if cur[0] == want: return False
        save(path, src.replace(cur[0], want, 1)); return True
    assert src.count(SERVER_ANCHOR) == 1, "server.js: static-site anchor not found exactly once"
    out = src.replace(SERVER_ANCHOR, SERVER_SNIPPET + SERVER_ANCHOR, 1)
    save(path, out)
    return True

def write_sitemap():
    prio = {"/":"1.0","/how-it-works":"0.9","/experience-it":"0.9","/pricing":"0.9","/for-parents":"0.8","/for-teachers":"0.8",
            "/compare":"0.8","/gamsat":"0.8","/gamsat-free":"0.7","/gamsat-free-cardiac":"0.6","/gamsat-free-oxygen":"0.6","/gamsat-free-membrane":"0.6","/gamsat-free-enzymes":"0.6","/gamsat-free-gases":"0.6","/gamsat-free-amino-acids":"0.6","/gamsat-free-sn1-sn2":"0.6","/gamsat-free-chirality":"0.6","/gamsat-free-ohm":"0.6","/gamsat-free-pressure":"0.6","/gamsat-free-flow":"0.6","/gamsat-free-eye":"0.6","/gamsat-free-estimating":"0.6","/gamsat-free-log-scales":"0.6","/gamsat-free-variation":"0.6","/gamsat-free-prefixes":"0.6","/mission":"0.6","/know-us":"0.6","/press":"0.6","/talk-to-us":"0.5","/privacy":"0.3","/terms":"0.3"}
    rows = []
    for f, p in PAGES.items():
        if not p["path"] or p["kind"] in ("noindex","404"): continue
        if not os.path.exists(os.path.join(ROOT, f)): continue
        u = SITE + p["path"]
        if p["kind"] == "ext":   # KW:GAMSAT-SEO — generated elsewhere: its existing row is kept verbatim (no lastmod churn); no row yet -> one is made
            _k = re.search(r"^.*<loc>" + re.escape(u) + r"</loc>.*$", open(os.path.join(ROOT, "sitemap.xml"), encoding="utf-8").read(), re.M)
            rows.append(_k.group(0) if _k else f"  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod><priority>{prio.get(p['path'],'0.5')}</priority></url>"); continue
        lm = PAGE_DATES.get(f, TODAY)
        rows.append(f"  <url><loc>{u}</loc><lastmod>{lm}</lastmod><priority>{prio.get(p['path'],'0.5')}</priority></url>")
    # KW:HUBS-SITEMAP 19 Oct 2026 — subject hubs (build-hub-pages.mjs): /hsc/, /hsc/biology/ ... before the concept rows.
    # An existing hub row is kept verbatim (no lastmod churn); a hub on disk with no row gets one.
    _old = open(os.path.join(ROOT, "sitemap.xml"), encoding="utf-8").read().split("\n")
    _oldhub = {re.search(r"<loc>([^<]*)</loc>", l).group(1): l for l in _old if re.search(r"<loc>https://knowhere\.me/(hsc|vce)/([^<]*/)?</loc>", l)}
    _hubs = []
    for cert in ("hsc", "vce"):
        for dp, dn, fn in os.walk(os.path.join(ROOT, cert)):
            if "index.html" in fn: _hubs.append(SITE + "/" + os.path.relpath(dp, ROOT).replace(os.sep, "/") + "/")
    for u in sorted(_hubs):
        rows.append(_oldhub.get(u) or f"  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod><priority>{'0.8' if u.count('/') <= 4 else '0.7'}</priority></url>")
    # KW:CONCEPT 17 Sep 2026 — the concept pages (/hsc/..., /vce/...) are generated by build-concept-pages.mjs
    # and are NOT in PAGES. Without this block every SEO regen silently dropped them out of the sitemap.
    # Rebuilt from disk each run, so the two generators can never revert each other.
    for cert in ("hsc", "vce"):
        base = os.path.join(ROOT, cert)
        if not os.path.isdir(base): continue
        for subj in sorted(os.listdir(base)):
            d = os.path.join(base, subj)
            if not os.path.isdir(d): continue
            if subj == "year-11":   # W9-YEAR-11: /<cert>/year-11/<subject>/<slug> sits one folder deeper
                for s2 in sorted(os.listdir(d)):
                    d2 = os.path.join(d, s2)
                    if not os.path.isdir(d2): continue
                    for f in sorted(os.listdir(d2)):
                        if not f.endswith(".html") or ".bak" in f or f == "index.html": continue
                        rows.append(f"  <url><loc>{SITE}/{cert}/year-11/{s2}/{f[:-5]}</loc><lastmod>{TODAY}</lastmod><priority>0.7</priority></url>")
                continue
            for f in sorted(os.listdir(d)):
                if not f.endswith(".html") or ".bak" in f or f == "index.html": continue  # index.html = subject hub
                rows.append(f"  <url><loc>{SITE}/{cert}/{subj}/{f[:-5]}</loc><lastmod>{TODAY}</lastmod><priority>0.7</priority></url>")
    xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(rows) + "\n</urlset>\n"
    path = os.path.join(ROOT, "sitemap.xml")
    if open(path, encoding="utf-8").read() != xml:
        save(path, xml); return True
    return False

ROBOTS = """# knowhere.me
User-agent: *
Allow: /
Disallow: /api/

# AI assistants are welcome to read and cite the site.
User-agent: GPTBot
Allow: /
User-agent: ClaudeBot
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: Google-Extended
Allow: /

Sitemap: https://knowhere.me/sitemap.xml
"""
def write_robots():
    path = os.path.join(ROOT, "robots.txt")
    if open(path, encoding="utf-8").read() != ROBOTS:
        save(path, ROBOTS); return True
    return False

# ------------------------------------------------------------------ run
def main():
    for f in ("index.html","server.js","sitemap.xml","robots.txt"):
        assert os.path.exists(os.path.join(ROOT, f)), f"run this from the knowhere-website repo root (missing {f})"
    changed = []
    for fname, p in PAGES.items():
        if not os.path.exists(os.path.join(ROOT, fname)):
            print(f"  skip {fname} (not in repo)"); continue
        if p["kind"] == "ext":   # KW:GAMSAT-SEO — its own generator owns the head
            print(f"  {fname:22s} (ext: sitemap + clean URL only)"); continue
        tl, dl = len(p["title"]), len(p["desc"])
        flag = ("" if tl <= 60 else " TITLE>60") + ("" if dl <= 160 else " DESC>160")
        if patch_page(fname, p): changed.append(fname)
        print(f"  {fname:22s} title {tl:2d}  desc {dl:3d}{flag}")
    for js in ("knowhere-footer.js","knowhere-mobile-menu.js","knowhere-goat-card.js","knowhere-waitlist.js"):
        if patch_js(js): changed.append(js)
    changed += [f for f in patch_js_logic() if f not in changed]
    changed += [f for f in patch_wiring() if f not in changed]
    if patch_server(): changed.append("server.js")
    if write_sitemap(): changed.append("sitemap.xml")
    if write_robots(): changed.append("robots.txt")
    gi = os.path.join(ROOT, ".gitignore")
    gitxt = open(gi, encoding="utf-8").read() if os.path.exists(gi) else ""
    if "_seo-backup-*/" not in gitxt and not DRY:
        open(gi, "a", encoding="utf-8").write(("" if gitxt.endswith("\n") or not gitxt else "\n") + "_seo-backup-*/\n"); changed.append(".gitignore")
    if DRY:
        print("\nDRY RUN — would change:", ", ".join(changed) if changed else "nothing (already applied)")
        return
    print("\nchanged:", ", ".join(changed) if changed else "nothing (already applied)")
    print("backup :", BACKUP if os.path.isdir(BACKUP) else "(none needed)")
    # receipts — read back from disk
    print("\nreceipts:")
    bad = 0
    for fname, p in PAGES.items():
        path = os.path.join(ROOT, fname)
        if not os.path.exists(path): continue
        if p["kind"] == "ext": continue   # KW:GAMSAT-SEO
        s = open(path, encoding="utf-8").read()
        ok = ("KNOWHERE:SEO-HEAD v2" in s and s.count("<title>") == 1 and s.count('name="description"') == 1
              and '<html lang="en-AU">' in s)
        if p["path"]: ok = ok and s.count('rel="canonical"') == 1
        lds = re.findall(r'<script type="application/ld\+json">\n(.*?)\n</script>', s, re.S)
        for ld in lds:
            try: json.loads(ld)
            except Exception as e: ok = False; print(f"    {fname}: JSON-LD invalid: {e}")
        leftovers = len(re.findall(r'href="(\./|/)?[a-z0-9-]+\.html', s))
        print(f"  {'OK ' if ok else 'BAD'} {fname:22s} ld+json:{len(lds)}  .html hrefs left:{leftovers}")
        bad += (not ok)
    if os.path.exists(os.path.join(ROOT, "compare.html")):
        fp = open(os.path.join(ROOT, "for-parents.html"), encoding="utf-8").read()
        ft = open(os.path.join(ROOT, "knowhere-footer.js"), encoding="utf-8").read()
        v21 = sum(1 for f in glob.glob(os.path.join(ROOT, "*.html")) if "knowhere-footer.js?v=21" in open(f, encoding="utf-8").read())
        wired = 'href="/compare"' in ft
        fp_links = 'yes' if 'href="/compare"' in fp else 'no (copy script owns that)'
        print(f"  {'OK ' if wired else 'BAD'} /compare in footer; footer v21 on {v21} pages; for-parents links it: {fp_links}")
    srv = open(os.path.join(ROOT, "server.js"), encoding="utf-8").read()
    print(f"  {'OK ' if SERVER_MARK in srv else 'BAD'} server.js redirects present")
    print(f"  sitemap urls: {open(os.path.join(ROOT,'sitemap.xml'),encoding='utf-8').read().count('<loc>')}")
    if bad:
        print(f"\n{bad} page(s) failed receipts — backups in {BACKUP}"); sys.exit(2)

if __name__ == "__main__":
    main()
PYEOF
KW_DRY=$DRY python3 "$TMP"
[ "$DRY" = "1" ] && exit 0
BK="$(ls -d _seo-backup-* 2>/dev/null | sort | tail -1 || true)"
for f in server.js knowhere-footer.js knowhere-mobile-menu.js knowhere-waitlist.js knowhere-goat-card.js; do
  [ -f "$f" ] || continue
  if ! node --check "$f" 2>&1; then
    echo "node --check FAILED on $f — restoring everything from $BK"
    [ -n "$BK" ] && cp "$BK"/* . && echo "restored."
    exit 1
  fi
done
echo "node --check OK: server.js + 4 nav/cta scripts"
echo
echo "next: git diff --stat   then   git add -A && git commit -m 'SEO v2: clean URLs, full heads, schema' && git push"
# KW:TEACH-SITE-V9 (25 Oct 2026)
# KW:TEACH-SITE-V10 (26 Oct 2026)
# KW:TEACH-SITE-V11 (30 Oct 2026)
# KW:TEACH-SITE-V12 (30 Oct 2026)
