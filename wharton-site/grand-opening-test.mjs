// Tests for the Grand Opening page (/grand-opening): the giveaway entry and the founding member rate.
// Run from anywhere:   node wharton-site/grand-opening-test.mjs
//
// A companion to site-test.mjs (which owns the rules for the whole site: links, forbidden words, SEO tags, overflow).
// This file proves what is particular to this page:
//   - the page exists only when live is true, "grand_opening.enabled" is true and there is an opening date; switching it
//     off (or setting live false) deletes the file and every link to it; an opening date in the past builds the closed state
//   - every number and sentence of the offer comes from the config, so changing the offer is a config edit, not a code edit
//   - the form posts one JSON lead to the CRM's book-trial door, tagged "WHARTON: Grand Opening, ...", says "saved" only when
//     the CRM says { ok: true }, needs at least one box ticked, ignores bots, and closes itself when opening day begins
// Needs python3 (the generator is run into temporary copies of the site) and Chromium at /opt/pw-browsers/chromium
// (CHROMIUM_PATH overrides). Nothing here touches wharton-site/ itself.
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, existsSync, mkdtempSync, cpSync, writeFileSync } from 'node:fs'
import { extname, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

const req = createRequire(import.meta.url)
let chromium
try { ({ chromium } = req('playwright-core')) } catch { ({ chromium } = req('playwright')) }

const SITE = dirname(fileURLToPath(import.meta.url))
const REPO = dirname(SITE)
const GEN = join(REPO, 'scripts', 'build_wharton.py')
const CRM = 'https://jctufxvmuvobaggxcwfn.supabase.co/functions/v1/book-trial'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain' }

let pass = 0, fail = 0
const check = (n, c, x = '') => { if (c) { console.log('PASS  ' + n); pass++ } else { console.log('FAIL  ' + n + (x ? '  ' + x : '')); fail++ } }
const read = (root, f) => readFileSync(join(root, f), 'utf8')
const strip = h => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')

// ── builds: the real generator, into throwaway copies of the site ──
const work = mkdtempSync(join(tmpdir(), 'wharton-go-'))
function build(name, cfg) {
  const dir = join(work, name)
  cpSync(SITE, dir, { recursive: true })
  const cfgPath = join(work, name + '.json')
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2))
  const r = spawnSync('python3', [GEN, '--out', dir, '--config', cfgPath], { encoding: 'utf8' })
  return { dir, status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}
const committed = JSON.parse(readFileSync(join(SITE, 'site.config.json'), 'utf8'))
const withGo = (patch = {}, top = {}) => ({ ...committed, ...top, grand_opening: { ...committed.grand_opening, ...patch } })

const real = build('real', committed).dir                                   // the committed config, as the owner has it
const soon = build('soon', { ...committed, live: false }).dir               // coming soon
const off = build('off', withGo({ enabled: false })).dir                    // switched off, from a folder that holds the old page
const past = build('past', withGo({}, { lastmod: '2027-03-01' })).dir       // built after opening day
const nodate = build('nodate', withGo({}, { opening_date: '' })).dir        // enabled, but nothing to count to
const other = build('other', withGo({ prize: 'a free six months', prize_value: '900', founding_price: '175', regular_price: '225', event_line: 'Doors open all day.' })).dir
const bad = build('bad', withGo({ founding_price: 'abc' }))

const page = read(real, 'grand-opening.html'), text = strip(page)

// ── static: what is built, and when ──
check('GO1 the committed site has the page, and it matches what the generator makes now (run: python3 scripts/build_wharton.py)',
  existsSync(join(SITE, 'grand-opening.html')) && read(SITE, 'grand-opening.html') === page)
check('GO2 live: indexable, canonical, in the sitemap, in llms.txt, with short links, and linked from the home countdown',
  /<meta name="robots" content="index, follow/.test(page) && /<link rel="canonical" href="https:\/\/wharton\.labyrinth\.vision\/grand-opening">/.test(page) &&
  /<loc>https:\/\/wharton\.labyrinth\.vision\/grand-opening<\/loc>/.test(read(real, 'sitemap.xml')) && /\/grand-opening/.test(read(real, 'llms.txt')) &&
  ['giveaway', 'founding', 'enter', 'win'].every(s => new RegExp('^/' + s + '\\s+/grand-opening\\s+301', 'm').test(read(real, '_redirects'))) &&
  /href="\/grand-opening"/.test(read(real, 'index.html')) && /data-book-trial/.test(read(real, 'index.html')))
const soonAll = ['grand-opening.html', 'index.html', 'llms.txt', '_redirects'].map(f => existsSync(join(soon, f)) ? f + '\n' + read(soon, f) : '').join('\n')
check('GO3 coming soon (live false): no page, no link, no short links, nothing about a giveaway or founding rate',
  !existsSync(join(soon, 'grand-opening.html')) && !/grand-opening|giveaway|founding/i.test(soonAll))
check('GO4 "enabled": false deletes the page from a folder that already has it, and removes every link and short link',
  !existsSync(join(off, 'grand-opening.html')) && !/grand-opening/.test(['index.html', 'sitemap.xml', 'llms.txt', '_redirects'].map(f => read(off, f)).join('\n')))
check('GO5 enabled but no opening date: no page (there is no "before opening day" to speak of)', !existsSync(join(nodate, 'grand-opening.html')))
check('GO6 a malformed amount stops the build and names the field', bad.status !== 0 && /grand_opening\.founding_price/.test(bad.out), bad.out.slice(0, 160))

// ── static: the content is the offer, word for word, and it comes from the config ──
const FACTS = ['Monday, February 1, 2027', '201 N Houston St, Wharton, TX 77488', 'A community signup event: meet the coaches, with food, drinks, and entertainment.',
  'Win a free year of training', 'One lucky winner trains free for a full year', '$1,800 value', 'The winner is drawn live at the event',
  'Founding Member Special', 'Once in a lifetime rate', '$150', '/mo for your first year', 'before opening day', "first month's deposit",
  'After February 1, the rate is $199/mo', 'When this window closes, it closes for good', 'Reply STOP']
const missing = FACTS.filter(f => !text.toLowerCase().includes(f.toLowerCase()))
check('GO7 the page carries the offer exactly as the flyer states it', missing.length === 0, missing.join(' | '))
const RULES = ['One entry per person', 'in person at the event', 'Online entries close at midnight before opening day',
  'must be at the event when their name is drawn', 'we draw again', 'no cash value', 'cannot be transferred']
const rulesMissing = RULES.filter(f => !text.toLowerCase().includes(f.toLowerCase()))
check('GO7b the page carries the giveaway rules Tony set (Dec 10, 2026)', rulesMissing.length === 0, rulesMissing.join(' | '))
const t2 = strip(read(other, 'grand-opening.html'))
check('GO8 change the config and the page follows (prize, value, both prices, event line, and no leftovers of the old numbers)',
  /Win a free six months/i.test(t2) && /\$900 value/.test(t2) && /\$175/.test(t2) && /\/mo for your first year/.test(t2) && /the rate is \$225\/mo/.test(t2) && /Doors open all day\./.test(t2) &&
  !/\$1,800|\$150|\$199/.test(t2))
check('GO9 online entries close at the start of opening day, Central time, written into the page', /data-closes="2027-02-01T00:00:00-06:00"/.test(page))
const pastPage = read(past, 'grand-opening.html')
check('GO10 built after opening day: the form is hidden, the closed message is showing, the free class is still offered',
  /<form class="w-form" data-wharton-giveaway[^>]*\shidden/.test(pastPage) && /<div class="go-closed">/.test(pastPage) && /Online entries are closed/.test(pastPage) && /first class is still free/.test(strip(pastPage)))
check('GO11 no em dash, no "teen" or age claim (no age range is confirmed for Wharton), no template leak, no to-do marker, no Fulshear address',
  !/—|&mdash;/.test(page) && !/\bteens?\b|ages? \d/i.test(text) && !/\bundefined\b|\bNaN\b|\{\{|\}\}|\[object /.test(page) && !/\bTBD\b|\bTODO\b/.test(page) && !/6615|Cross Creek|77441/.test(page))
const ld = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => { try { return JSON.parse(m[1]) } catch { return null } })
const ev = ld.find(x => x && x['@type'] === 'Event')
check('GO12 structured data parses: breadcrumbs, an Event dated opening day at the Wharton address, and the FAQ',
  ld.length >= 3 && ld.every(Boolean) && ld.some(x => x['@type'] === 'BreadcrumbList') && ev && ev.startDate === '2027-02-01' && ev.location.address.streetAddress === '201 N Houston St' && ev.location.address.postalCode === '77488' && ld.some(x => x['@type'] === 'FAQPage'))
const title = (page.match(/<title>([^<]*)<\/title>/) || [])[1] || '', desc = (page.match(/<meta name="description" content="([^"]*)"/) || [])[1] || ''
check('GO13 one h1, a title of 15 to 75 characters, a description of 70 to 175', (page.match(/<h1[\s>]/g) || []).length === 1 && title.length >= 15 && title.length <= 75 && desc.length >= 70 && desc.length <= 175, `${title.length}/${desc.length}`)
const idsOn = html => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]))
const ownIds = idsOn(page), badLinks = []
for (const m of page.matchAll(/<a [^>]*href="([^"#][^"]*)"/g)) {
  const href = m[1]; if (!href.startsWith('/')) continue
  const [path, frag] = href.split('#'); const f = path === '/' ? 'index.html' : path.endsWith('/') ? path.slice(1) + 'index.html' : path.slice(1) + '.html'
  if (!existsSync(join(real, f))) { badLinks.push(href); continue }
  if (frag && !idsOn(read(real, f)).has(frag)) badLinks.push(href)
}
for (const m of page.matchAll(/href="#([^"]+)"/g)) if (!ownIds.has(m[1])) badLinks.push('#' + m[1])
check('GO14 every link on the page resolves, fragments included', badLinks.length === 0, badLinks.join(', '))
check('GO15 the honeypot is in the form and out of the tab order; the consent line is above the button',
  /class="hp-field"[\s\S]*name="company" tabindex="-1"/.test(page) && page.indexOf('w-form__consent') < page.indexOf('w-form__submit'))

// ── browser ──
const TYPE_OF = f => TYPES[extname(f)] || 'application/octet-stream'
function serve(root) {
  return new Promise(res => {
    const server = createServer((q, r) => {
      let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; else if (!extname(p)) p += '.html'
      const f = join(root, p); if (!existsSync(f)) { r.writeHead(404); return r.end('not found') }
      r.writeHead(200, { 'content-type': TYPE_OF(f) }); r.end(readFileSync(f))
    })
    server.listen(0, () => res({ server, base: 'http://127.0.0.1:' + server.address().port }))
  })
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', args: ['--no-proxy-server'] })
const REAL = await serve(real)
const OPEN_NOW = Date.UTC(2026, 11, 10, 18), AFTER = Date.UTC(2027, 1, 1, 12)   // a week of December, and noon on opening day

async function open(now = OPEN_NOW, vw = 1280, vh = 900) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh } })
  const pg = await ctx.newPage(); const errors = []
  pg.on('pageerror', e => errors.push(String(e)))
  await pg.route(/api\.fontshare\.com/, r => r.abort())
  await pg.addInitScript(t => { Date.now = () => t }, now)
  return { ctx, pg, errors }
}
const ok = r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
async function submit(respond, fields = {}, { enter = true, rate = true, now = OPEN_NOW } = {}) {
  const { ctx, pg, errors } = await open(now)
  const sent = []
  await pg.route(CRM, async route => { sent.push({ method: route.request().method(), ct: route.request().headers()['content-type'], body: JSON.parse(route.request().postData() || 'null') }); await respond(route) })
  await pg.goto(REAL.base + '/grand-opening', { waitUntil: 'load' })
  const F = 'form[data-wharton-giveaway] '
  const vals = { name: 'Test Parent', email: 'test@example.com', phone: '2815550100', who: 'kids', ...fields }
  for (const [k, v] of Object.entries(vals)) {
    const el = pg.locator(F + `[name="${k}"]`).first()
    if (k === 'who') await el.selectOption(v); else if (k === 'company') await el.evaluate((e, x) => { e.value = x }, v); else await el.fill(v)
  }
  await pg.locator(F + '[name="enter"]').setChecked(enter); await pg.locator(F + '[name="rate"]').setChecked(rate)
  await pg.locator(F + 'button[type=submit]').click(); await pg.waitForTimeout(450)
  const state = await pg.evaluate(() => {
    const f = document.querySelector('form[data-wharton-giveaway]'), w = f.closest('.go-form'), s = w.querySelector('.form-success'), e = f.querySelector('.w-form__error'), p = f.querySelector('.go-pick-error')
    const shown = el => !el.hidden && getComputedStyle(el).display !== 'none'
    return { formHidden: f.hidden || getComputedStyle(f).display === 'none', success: s.classList.contains('show') && shown(s), title: s.querySelector('.form-success__title').textContent, text: s.querySelector('.form-success__text').textContent,
      errorShown: shown(e), errorText: e.innerText, pickShown: shown(p), btnDisabled: f.querySelector('button[type=submit]').disabled }
  })
  await ctx.close()
  return { sent, state, errors }
}

{
  const both = await submit(ok, { who: 'kids' })
  const b = both.sent[0] && both.sent[0].body
  check('GO20 the form posts once, as JSON, to the CRM book-trial door', both.sent.length === 1 && both.sent[0].method === 'POST' && /application\/json/.test(both.sent[0].ct))
  check('GO21 the lead is name, email, phone, a programme from the CRM list and a note that tags it: giveaway entry, rate request, who, and the page',
    b && b.name === 'Test Parent' && b.email === 'test@example.com' && b.phone === '2815550100' && b.program === 'Kids 3-6' &&
    b.note === 'WHARTON: Grand Opening, giveaway entry, wants the founding rate ($150/mo for the first year), for a child, from /grand-opening' &&
    Object.keys(b).sort().join() === 'email,name,note,phone,program' && !('trialAt' in b) && !('company' in b), JSON.stringify(b))
  check('GO22 both boxes: the visitor is told they are entered and that the rate request was received, with the phone number to call',
    both.state.success && both.state.formHidden && /entered, and we have your request/i.test(both.state.title) && /drawn live/.test(both.state.text) && /\$150\/mo/.test(both.state.text) && /\(832\) 400-5532/.test(both.state.text), JSON.stringify(both.state))
  const e = await submit(ok, { who: 'adult' }, { rate: false }), r = await submit(ok, { who: 'womens' }, { enter: false })
  check('GO23 giveaway only: the note says only that, the message is about the draw',
    e.sent[0].body.note === 'WHARTON: Grand Opening, giveaway entry, for an adult, from /grand-opening' && /^You are entered!/.test(e.state.title) && !/deposit/.test(e.state.text) && e.sent[0].body.program === 'Adult BJJ')
  check('GO24 rate only: the note says only that, and who it is for',
    r.sent[0].body.note === "WHARTON: Grand Opening, wants the founding rate ($150/mo for the first year), for an adult, for women's self defense, from /grand-opening", r.sent[0].body.note)
  check('GO24b rate only: no mention of the giveaway in the note, and the message is about the deposit', !/giveaway/.test(r.sent[0].body.note) && /deposit/.test(r.state.text) && !/drawn live/.test(r.state.text) && /We have your request/.test(r.state.title))
  const none = await submit(ok, {}, { enter: false, rate: false })
  check('GO25 neither box ticked: nothing is sent, nothing is called saved, and the page says to choose one', none.sent.length === 0 && !none.state.success && none.state.pickShown && !none.state.formHidden)
  const notOk = [['{ok:false}', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false}' })], ['HTTP 500', r => r.fulfill({ status: 500, body: 'oops' })],
    ['{}', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' })], ['"ok":"true"', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":"true"}' })], ['network failure', r => r.abort()]]
  const wrong = []
  for (const [label, respond] of notOk) { const x = await submit(respond); if (x.state.success || x.state.formHidden || !x.state.errorShown || !/\(832\) 400-5532/.test(x.state.errorText) || x.state.btnDisabled) wrong.push(label) }
  check('GO26 "saved" is NEVER shown unless the CRM said ok:true (the error and the phone number show instead, and the form stays)', wrong.length === 0, wrong.join(', '))
  const hp = await submit(ok, { company: 'http://spam.example' })
  check('GO27 the honeypot stops a bot: nothing sent, nothing shown', hp.sent.length === 0 && !hp.state.success)
  const inv = await submit(ok, { name: '', email: 'not-an-email' })
  check('GO28 invalid input is not sent', inv.sent.length === 0 && !inv.state.success)
  const { ctx, pg } = await open(AFTER)
  const sentLate = []; await pg.route(CRM, r => { sentLate.push(1); ok(r) })
  await pg.goto(REAL.base + '/grand-opening', { waitUntil: 'load' })
  const st = await pg.evaluate(() => { const f = document.querySelector('form[data-wharton-giveaway]'), c = document.querySelector('.go-closed'); return { formHidden: f.hidden || getComputedStyle(f).display === 'none', closedShown: !c.hidden && getComputedStyle(c).display !== 'none', text: c.innerText } })
  check('GO30 read after the cutoff: closed message visible, form hidden, nothing sent', st.formHidden && st.closedShown && /closed/i.test(st.text) && sentLate.length === 0, JSON.stringify(st))
  await ctx.close()
  // A page left open past the cutoff: the submit must be refused locally, even though the form was on screen when it loaded.
  const o = await open(OPEN_NOW); const sentMid = []; await o.pg.route(CRM, r => { sentMid.push(1); ok(r) })
  await o.pg.goto(REAL.base + '/grand-opening', { waitUntil: 'load' })
  await o.pg.fill('form[data-wharton-giveaway] [name=name]', 'Late Larry'); await o.pg.fill('form[data-wharton-giveaway] [name=email]', 'late@example.com')
  await o.pg.evaluate(t => { Date.now = () => t }, AFTER)
  await o.pg.click('form[data-wharton-giveaway] button[type=submit]'); await o.pg.waitForTimeout(300)
  const mid = await o.pg.evaluate(() => ({ formHidden: document.querySelector('form[data-wharton-giveaway]').hidden, closed: !document.querySelector('.go-closed').hidden }))
  check('GO31 a page left open past the cutoff refuses the submit, sends nothing and switches to the closed message', sentMid.length === 0 && mid.formHidden && mid.closed, JSON.stringify(mid))
  await o.ctx.close()

  // layout and access
  for (const [vw, vh] of [[390, 844], [1280, 900]]) {
    const x = await open(OPEN_NOW, vw, vh)
    await x.pg.goto(REAL.base + '/grand-opening', { waitUntil: 'load' })
    const m = await x.pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      wide: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > document.documentElement.clientWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('.hp-field') }).slice(0, 2).map(e => e.tagName + '.' + e.className) }))
    check(`GO32 no horizontal overflow at ${vw}px, and no script errors`, m.sw <= m.cw && x.errors.length === 0, `${m.sw}>${m.cw} ${m.wide.join(',')} ${x.errors.join('|')}`)
    if (vw === 390) {
      const labels = await x.pg.evaluate(() => [...document.querySelectorAll('form[data-wharton-giveaway] input:not([type=hidden]), form[data-wharton-giveaway] select')].filter(e => !e.closest('.hp-field')).map(e => e.labels && e.labels.length > 0))
      check('GO33 every visible form control has a label (the two checkboxes are wrapped by theirs)', labels.length === 6 && labels.every(Boolean), JSON.stringify(labels))
      const box = await x.pg.evaluate(() => { const c = document.querySelector('.go-check input'); const r = c.getBoundingClientRect(); return [r.width, r.height] })
      check('GO34 the checkboxes are big enough to tap (at least 20px)', box[0] >= 20 && box[1] >= 20, box.join('x'))
    }
    await x.ctx.close()
  }
}
REAL.server.close()
console.log(`\n${pass} passed, ${fail} failed`)
await browser.close()
process.exit(fail ? 1 : 0)
