// Runs each of Next's features on the same site with React and with Raptor. Both must do the same.
import http from 'node:http';
import { expect, test } from '@playwright/test';
import { KINDS, ORIGINS } from './sites.mjs';

/** Leaves /leave by each of these buttons and then goes back, and tells where that led. `keeps` is what the page has to keep. */
const leaveBy = (ids, keeps) => ['/a', async (p) => {
  const o = [];
  for (const id of ids) {
    // Not as new documents: that cancels what a page still fetches ahead, and WebKit counts each of those as an error of the page.
    for (const [to, title] of [['/a', 'A'], ['/leave', 'Leave']]) {
      await p.evaluate((x) => window.next.router.push(x), to);
      await p.waitForSelector(`h1:text-is("${title}")`);
    }
    await p.waitForTimeout(400);
    await p.click('#layout-count');
    const before = await p.evaluate(() => history.length);
    await p.click(`#${id}`);
    const at = async () => `${await p.locator('h1').allTextContents()} ${new URL(p.url()).pathname}`;
    await p.waitForSelector('h1:text("B")', { timeout: 3000 }).catch(() => {});
    await p.waitForTimeout(300);
    o.push(`${id}: ${await at()}${keeps ? ` ${await p.textContent('#layout-count')}, history ${await p.evaluate(() => history.length) - before}` : ''}`);
    await p.goBack();
    await p.waitForTimeout(500);
    o.push(await at());
  }
  return o.join(' | ');
}];
/** Does something, and tells what `at` says when the browser next draws. */
const onNextFrame = async (p, at, act) => {
  await p.evaluate((q) => { window.__first = new Promise((r) => { window.__watch = () => requestAnimationFrame(() => r(document.querySelector(q).textContent)); }); }, at);
  await p.evaluate(`(${act})(); __watch()`);
  return p.evaluate(() => window.__first);
};

// name: [address, what to do and report, when to start, browser options]
const TRIES = {
 'Links and layouts keep their state': ['/', async (p) => { await p.click('#layout-count'); await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); return p.textContent('#layout-count'); }],
 'Page titles (metadata)': ['/', async (p) => { await p.click('#to-b'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(200); return p.title(); }],
 'a screen reader is told of each new page': ['/', async (p) => { const at = () => p.evaluate(() => { const all = document.querySelectorAll('next-route-announcer'); const [text] = all[0].shadowRoot.childNodes; return `${all.length} ${all[0].style.cssText} ${text.outerHTML}`; }); const o = [await at()]; await p.click('#to-b'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(300); o.push(await at()); await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); await p.waitForTimeout(300); o.push(await at()); await p.goBack(); await p.waitForTimeout(300); return [...o, await at()].join(' '); }],
 'loading.js on a slow page': ['/', async (p) => { await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 900 }); await p.waitForSelector('h1:text("Slow")'); return 'shown'; }],
 'Streaming with Suspense, first load': ['/stream', async (p) => { await p.waitForSelector('#wait'); await p.waitForTimeout(500); await p.click('#early-count'); const early = await p.textContent('#early-count'); const still = await p.isVisible('#wait'); await p.waitForSelector('#late'); await p.waitForTimeout(400); await p.click('#late-count'); return `${early} ${still} ${await p.textContent('#late-count')}`; }, 'commit'],
 // Safari can hold back the first part until the rest is here (see the README).
 'Streaming with Suspense, after a link': ['/', async (p) => { await p.click('#to-stream'); if (p.context().browser().browserType().name() !== 'webkit') await p.waitForSelector('#wait', { timeout: 1200 }); await p.waitForSelector('#late'); await p.click('#late-count'); return p.textContent('#late-count'); }],
 'Dynamic and catch-all routes': ['/', async (p) => { await p.click('#to-posts-1-x-y'); await p.waitForSelector('h1:text("Rest")'); return p.textContent('#where'); }],
 'useSearchParams and router.push': ['/search', async (p) => { await p.click('#push'); await p.waitForSelector('h1:text("dog")'); return p.textContent('#q'); }],
 'history.pushState (shallow)': ['/search', async (p) => { await p.click('#shallow'); await p.waitForTimeout(300); return p.textContent('#tab'); }],
 'next/form search': ['/search', async (p) => { await p.evaluate(() => { window.__same = 1; }); await p.fill('#form-q', 'cat'); await p.click('#form-go'); await p.waitForSelector('h1:text("cat")'); return `no reload: ${await p.evaluate(() => window.__same === 1)}`; }],
 'error.js and reset': ['/boom', async (p) => { await p.click('#break'); await p.waitForSelector('#err'); const t = await p.textContent('#err'); await p.click('#reset'); await p.waitForSelector('#break'); return t; }],
 'what is said of an error an error.js shows, and of a crash': ['/boom', async (p) => { const said = []; p.on('console', (m) => m.type() === 'error' && said.push(m.text().split('\n')[0])); p.on('pageerror', (e) => said.push(`uncaught ${e.message}`)); await p.evaluate(() => { console.error = () => {}; }); await p.click('#break'); await p.waitForSelector('#err'); await p.goto(new URL('/crash', p.url()).href); await p.waitForTimeout(400); await p.click('#break'); await p.waitForSelector('text=load'); await p.waitForTimeout(300); return said.join(' | '); }],
 'notFound() after a link': ['/', async (p) => { await p.click('#to-gone'); await p.waitForSelector('h1:text("Not here")'); return 'shown'; }],
 'Link to a page that does not exist': ['/', async (p) => { await p.click('#to-missing'); await p.waitForSelector('h1'); await p.waitForFunction(() => !/Home/.test(document.querySelector('h1')?.textContent)); return p.textContent('h1'); }],
 'Parallel routes': ['/par', async (p) => { await p.click('#to-par-in'); await p.waitForSelector('h1:text("Par in")'); return p.textContent('#side'); }],
 'Intercepted routes (photo in a modal)': ['/photos', async (p) => { await p.click('#photo'); await p.waitForTimeout(900); return `modal ${await p.isVisible('#in-modal')} list still there ${await p.isVisible('h1:text("Photos")')}`; }],
 'template.js': ['/tmpl/one', async (p) => { await p.click('#tmpl-count'); await p.click('#to-tmpl-two'); await p.waitForSelector('h1:text("two")'); return p.textContent('#tmpl-count'); }],
 'redirect() in a page': ['/redir', async (p) => { await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'Proxy (middleware) redirect': ['/', async (p) => { await p.click('#to-old'); await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'Proxy (middleware) rewrite': ['/', async (p) => { await p.click('#to-alias'); await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'Hash links': ['/long', async (p) => { await p.click('#hash'); await p.waitForTimeout(300); return p.evaluate(() => scrollY > 1500); }],
 'Scroll kept on Back': ['/long', async (p) => { await p.evaluate(() => scrollTo(0, 2500)); await p.click('#down-a'); await p.waitForSelector('h1:text("A")'); await p.waitForTimeout(200); const top = await p.evaluate(() => scrollY); await p.goBack(); await p.waitForSelector('#far'); await p.waitForTimeout(500); return `top ${top}, back ${await p.evaluate(() => scrollY > 1500)}`; }],
 'Several root layouts': ['/', async (p) => { await p.click('#to-shop'); await p.waitForSelector('#shop'); await p.waitForTimeout(400); const a = await p.evaluate(() => `${document.documentElement.dataset.shop} nav ${!!document.querySelector('nav')} htmls ${document.querySelectorAll('html').length}`); await p.click('#shop-home'); await p.waitForSelector('h1:text("Home")'); return a; }],
 'Form with a server action': ['/forms', async (p) => { await p.fill('#item-in', 'milk'); await p.click('#add'); await p.waitForFunction(() => document.querySelector('#item')?.textContent === 'milk', null, { timeout: 4000 }); return 'saved'; }],
 'useFormStatus': ['/forms', async (p) => { await p.fill('#item-in', 'eggs'); await p.click('#add'); await p.waitForTimeout(150); return p.textContent('#add'); }],
 'useActionState form': ['/forms', async (p) => { await p.fill('#word', 'hey'); await p.click('#check'); await p.waitForTimeout(100); const busy = await p.textContent('#check'); await p.waitForFunction(() => document.querySelector('#state').textContent === '1:hey', null, { timeout: 4000 }); return `${busy}, field after: "${await p.inputValue('#word')}"`; }],
 'Form with a browser function': ['/forms', async (p) => { await p.fill('#c', 'yo'); await p.click('#c-go'); await p.waitForTimeout(400); return p.textContent('#c-out'); }],
 'Server action that redirects': ['/forms', async (p) => { await p.click('#go'); await p.waitForSelector('h1:text("B")'); return new URL(p.url()).pathname; }],
 'useOptimistic': ['/forms', async (p) => { await p.click('#hope-go'); await p.waitForTimeout(150); const a = await p.textContent('#hope'); await p.waitForTimeout(800); return `${a} then ${await p.textContent('#hope')}`; }],
 'next/image, next/script, next/dynamic': ['/extras', async (p) => { await p.waitForSelector('#dyn'); return `${await p.textContent('#dyn')} ${await p.evaluate(() => window.__script + ' ' + document.querySelector('#img').naturalWidth)}`; }],
 'useLinkStatus': ['/extras', async (p) => { await p.click('#slow-link'); await p.waitForTimeout(300); const a = await p.textContent('#link-status'); await p.waitForSelector('h1:text("Slow2")'); return a; }],
 'Activity keeps hidden state': ['/extras', async (p) => { await p.click('#act-count'); await p.click('#hide'); await p.waitForTimeout(200); await p.click('#hide'); await p.waitForTimeout(200); return p.textContent('#act-count'); }],
 'View transitions': ['/vt', async (p) => { await p.evaluate(() => { const s = document.startViewTransition; window.__vt = 0; if (s) document.startViewTransition = function (...a) { window.__vt++; return s.apply(this, a); }; }); await p.click('#vt'); await p.waitForTimeout(600); return `${await p.textContent('#vt-out')} animated ${await p.evaluate(() => window.__vt > 0)}`; }],
 'server action with a bound value': ['/hard', async (p) => { await p.click('#bump'); await p.waitForTimeout(500); await p.click('#bump'); await p.waitForTimeout(500); return p.textContent('#n'); }],
 'fields after submit': ['/hard', async (p) => { await p.fill('#t', 'mine'); await p.fill('#un', 'typed'); await p.selectOption('#sel', 'x'); await p.click('#main'); await p.waitForTimeout(400); return [await p.textContent('#log'), await p.inputValue('#t'), await p.inputValue('#un'), await p.isChecked('#ck'), await p.inputValue('#sel')].join('|'); }],
 'onSubmit can stop it': ['/hard', async (p) => { await p.click('#stop'); await p.waitForTimeout(300); return `[${await p.textContent('#log')}]`; }],
 'button with its own action': ['/hard', async (p) => { await p.click('#alt'); await p.waitForTimeout(300); return p.textContent('#log'); }],
 'Enter key': ['/hard', async (p) => { await p.press('#t', 'Enter'); await p.waitForTimeout(300); return p.textContent('#log'); }],
 'three quick submits': ['/hard', async (p) => { for (let i = 0; i < 3; i++) await p.click('#many'); await p.waitForTimeout(1200); return p.textContent('#count'); }],
 'action from a click': ['/hard', async (p) => { await p.click('#plain'); await p.waitForTimeout(500); return (await p.textContent('#r')) + (await p.textContent('#plain')); }],
 'failed action reaches error.js': ['/hard', async (p) => { await p.click('#boom'); await p.waitForSelector('#err'); return p.textContent('#err'); }],
 'failed transition reaches error.js': ['/hard', async (p) => { await p.click('#tboom'); await p.waitForSelector('#err'); return p.textContent('#err'); }],
 'submit before the page is ready': ['/hard', async (p) => { await p.click('#bump'); await p.waitForTimeout(900); return p.textContent('#n'); }, 'commit'],
 'no JavaScript': ['/hard', async (p) => { await p.click('#bump'); await p.waitForTimeout(700); return p.textContent('#n'); }, 'load', { javaScriptEnabled: false }],
 'modal: open, back, open, reload': ['/photos', async (p) => { const at = async () => `${await p.locator('#in-modal').count()}${await p.locator('h1').first().textContent()}`; const o = []; await p.click('#photo'); await p.waitForTimeout(500); o.push(await at()); await p.goBack(); await p.waitForTimeout(400); o.push(await at()); await p.goForward(); await p.waitForTimeout(400); o.push(await at()); await p.reload(); await p.waitForTimeout(500); o.push(await at()); return o.join(' > '); }],
 'loading screen timing': ['/', async (p) => { await p.evaluate(() => { window.__seen = []; new MutationObserver(() => { const t = document.querySelector('#loading') ? 'loading' : document.querySelector('h1')?.textContent; if (window.__seen.at(-1) !== t) window.__seen.push(t); }).observe(document.body, { childList: true, subtree: true }); }); await p.click('#to-slow'); await p.waitForSelector('h1:text("Slow")'); return p.evaluate(() => window.__seen.join(' > ')); }],
 'loading screen of a page already on its way': ['/', async (p) => { const seen = []; for (let i = 0; i < 6; i++) { await p.goto(new URL('/', p.url()).href); await p.waitForTimeout(500); await p.click('#to-slow'); await p.waitForTimeout(350); seen.push(await p.locator('#loading').count()); await p.waitForSelector('h1:text("Slow")'); } return seen.join(''); }],
 'Back and Forward from a loading screen': ['/', async (p) => { const o = []; await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); await p.click('#to-slow'); await p.waitForSelector('#loading'); await p.goBack(); await p.waitForTimeout(300); o.push(await p.textContent('h1')); await p.goForward(); await p.waitForSelector('h1:text("Slow")'); o.push(new URL(p.url()).pathname); await p.goBack(); await p.waitForTimeout(400); o.push(await p.textContent('h1'), new URL(p.url()).pathname); return o.join(' '); }],
 'reload, Back, Forward': ['/', async (p) => { const o = []; const at = async () => { await p.waitForTimeout(500); o.push(`${await p.textContent('h1')}${new URL(p.url()).pathname}`); }; await p.click('#to-a'); await at(); await p.click('#to-b'); await at(); await p.reload(); await at(); await p.goBack(); await at(); await p.goForward(); await at(); await p.goBack(); await at(); await p.goBack(); await at(); return o.join(' '); }],
 'a crash nothing catches': ['/crash', async (p) => { await p.click('#break'); await p.waitForSelector('text=load'); await p.waitForTimeout(400); return (await p.locator('body').innerText()).replace(/\s+/g, ' ') + ' ' + await p.locator('button').count(); }],
 'the page you leave a loading screen for': ['/', async (p) => { await p.click('#to-slow'); await p.waitForTimeout(150); await p.click('#to-a'); await p.waitForTimeout(1600); return `${await p.textContent('h1')} ${await p.locator('h1').count()} ${new URL(p.url()).pathname}`; }],
 // Safari can hold back the end of a page's data until more comes. This always does.
 'loading screen when the data is held back': ['/', async (p) => { await p.route(/\/slow\?/, async (r) => (r.request().headers()['next-router-prefetch'] || r.request().headers()['next-router-segment-prefetch'] ? r.continue() : r.fulfill({ response: await r.fetch() }))); await p.reload(); await p.waitForTimeout(300); await p.click('#layout-count'); await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 900 }); const at = new URL(p.url()).pathname; await p.waitForSelector('h1:text("Slow")'); return `${at} ${await p.locator('#loading').count()} ${await p.locator('h1').count()} ${await p.textContent('#layout-count')}`; }],
 'loading screen when the end of the data is held back': ['/', async (p) => { await p.addInitScript(() => { const real = window.fetch; window.fetch = async (...a) => { const r = await real(...a); if (!/\/slow\?/.test(r.url)) return r; const held = []; let size = 0; const body = r.body.pipeThrough(new TransformStream({ transform(x, c) { size += x.length; if (size > 5100) held.push(x); else c.enqueue(x); }, flush(c) { held.forEach((x) => c.enqueue(x)); } })); return Object.defineProperty(new Response(body, r), 'url', { value: r.url }); }; }); await p.reload(); await p.waitForTimeout(500); await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 600 }); await p.waitForSelector('h1:text("Slow")'); return `${await p.locator('#loading').count()} ${await p.locator('h1').count()} ${await p.title()}`; }],
 // A promise that never settles holds all that wait on it. One shared by every loading screen would keep each page in memory.
 'loading screens leave no pages waiting for ever': ['/', async (p) => { await p.addInitScript(() => { const { then } = Promise.prototype; window.__waits = new Map(); Promise.prototype.then = function (...a) { if (!window.__waits.has(this)) { const end = () => window.__waits.set(this, NaN); then.call(this, end, end); } window.__waits.set(this, (window.__waits.get(this) ?? 0) + 1); return then.apply(this, a); }; }); await p.route(/\/slow\?/, async (r) => (r.request().headers()['next-router-prefetch'] || r.request().headers()['next-router-segment-prefetch'] ? r.continue() : r.fulfill({ response: await r.fetch() }))); await p.reload(); await p.waitForTimeout(300); for (let i = 0; i < 3; i++) { await p.click('#to-slow'); await p.waitForSelector('#loading', { timeout: 900 }); await p.waitForSelector('h1:text("Slow")'); await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); } return p.evaluate(() => `kept waiting by all three: ${[...window.__waits.values()].filter((n) => n >= 3).length}`); }],
 'slow page with no loading.js, under two layouts': ['/deep/one', async (p) => { await p.click('#layout-count'); await p.evaluate(() => { window.__seen = []; new MutationObserver(() => { const t = document.querySelector('h1')?.textContent ?? 'nothing'; if (window.__seen.at(-1) !== t) window.__seen.push(t); }).observe(document, { childList: true, subtree: true }); }); await p.click('#to-far'); await p.waitForTimeout(500); const during = await p.locator('h1').allTextContents(); await p.waitForSelector('h1:text("Far")'); return `${during} ${await p.evaluate(() => window.__seen.at(-1))} ${await p.textContent('#layout-count')} ${await p.locator('h1').count()} ${await p.evaluate(() => window.__seen.includes('nothing'))}`; }],
 'leaving while the next page\'s code loads': ['/', async (p) => { const own = await (await p.request.get(p.url())).text(); await p.route(/\/_next\/static\/chunks\/.*\.js/, async (r) => { if (!own.includes(new URL(r.request().url()).pathname)) await new Promise((q) => setTimeout(q, 1000)); await r.continue().catch(() => {}); }); await p.reload(); await p.waitForTimeout(300); await p.click('#to-search'); await p.waitForTimeout(200); await p.click('#to-b'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(1300); return `${await p.locator('h1').allTextContents()} ${new URL(p.url()).pathname}`; }],
 'pages are fetched ahead a few at a time, and not those scrolled past': ['/many', async (p) => { const asked = new Set(); const held = []; let hold = true; await p.route(/_rsc/, (r) => { const h = r.request().headers(); const ahead = h['next-router-prefetch'] || h['next-router-segment-prefetch']; if (ahead) asked.add(new URL(r.request().url()).pathname); if (ahead && hold) held.push(r); else r.continue(); }); await p.reload(); await p.waitForTimeout(700); const o = `${asked.size < 10 ? "a few" : asked.size} at once`; await p.evaluate(() => scrollTo(0, 3000)); await p.waitForTimeout(200); await p.evaluate(() => scrollTo(0, 6000)); await p.waitForTimeout(200); await p.click('#many-59'); await p.waitForSelector('h1:text("Post")'); hold = false; for (const r of held) r.continue().catch(() => {}); await p.evaluate(() => scrollTo(0, 0)); for (let i = 0; i < 40 && !asked.has('/shop'); i++) await p.waitForTimeout(100); return `${o} ${asked.has('/posts/30') ? 'one scrolled past was fetched' : 'none scrolled past'}, the rest later ${asked.has('/shop')}`; }],
 'page data is asked for at the address the server expects': ['/photos', async (p) => { const kinds = new Set(); const moved = []; p.on('response', (r) => { const h = r.request().headers(); if (!h.rsc) return; for (const name of ['next-url', 'next-router-prefetch', 'next-router-state-tree']) if (h[name]) kinds.add(name); const to = r.headers().location; if (to && new URL(to, r.url()).pathname === new URL(r.url()).pathname) moved.push(to); }); await p.reload(); await p.waitForTimeout(500); await p.click('#photo'); await p.waitForSelector('#in-modal'); await p.goto(new URL('/libs', p.url()).href); await p.waitForTimeout(500); await p.click('#to-drawn'); await p.waitForSelector('h1:text("Slow")'); return `asked in ${kinds.size > 1 ? 'several ways' : 'one way'}, sent elsewhere ${moved.length} times`; }],
 'a link pointed at is fetched before the rest, and links the pointer passes over are not all fetched': ['/many', async (p) => { const asked = new Set(); const held = []; let hold = true; await p.route(/_rsc/, (r) => { const h = r.request().headers(); const ahead = h['next-router-prefetch'] || h['next-router-segment-prefetch']; if (ahead) asked.add(new URL(r.request().url()).pathname); if (ahead && hold) held.push(r); else r.continue(); }); await p.reload(); await p.waitForTimeout(700); await p.hover('#many-3'); await p.waitForTimeout(200); const o = `pointed at: ${asked.has('/posts/3')}`; for (let i = 10; i < 40; i++) await p.hover(`#many-${i}`); await p.waitForTimeout(200); const many = asked.size > 20 ? asked.size : 'a few'; hold = false; for (const r of held) r.continue().catch(() => {}); for (let i = 0; i < 40 && !asked.has('/posts/39'); i++) await p.waitForTimeout(100); return `${o}, passed over: ${many}, the last: ${asked.has('/posts/39')}`; }],
 'pages the server draws are not drawn before a click': ['/a', async (p) => { const drawn = []; p.on('request', (r) => { const h = r.headers(); if (h.rsc && !h['next-router-prefetch']) drawn.push(new URL(r.url()).pathname); }); await p.goto(new URL('/libs', p.url()).href); await p.waitForTimeout(1000); await p.hover('#to-drawn'); await p.waitForTimeout(300); const o = [drawn.splice(0)]; await p.click('#to-drawn'); await p.waitForSelector('h1:text("Slow")'); return JSON.stringify([...o, drawn.filter((x) => x === '/slow')]); }],
 'redirect() as the browser draws': leaveBy(['render', 'render-push', 'render-transition'], true),
 'redirect() in an event, a transition and a form': leaveBy(['event', 'transition', 'transition-later', 'form'], true),
 'a server action that redirects, called each way': leaveBy(['action', 'action-transition', 'action-form']),
 'a link to a page that redirects': ['/libs', async (p) => { await p.click('#layout-count'); await p.click('#to-moved'); await p.waitForSelector('h1:text("B")'); await p.waitForTimeout(300); const o = [new URL(p.url()).pathname, await p.locator('h1').allTextContents(), await p.textContent('#layout-count')]; await p.goBack(); await p.waitForTimeout(500); return [...o, new URL(p.url()).pathname, await p.locator('h1').allTextContents()].join(' '); }],
 'a row scrolled to while the browser is never idle': ['/a', async (p) => { await p.addInitScript(() => { window.requestIdleCallback = () => 0; }); await p.goto(new URL('/cards', p.url()).href); await p.waitForSelector('article.ready button.ready'); await p.evaluate(() => scrollTo(0, 1e6)); await p.waitForSelector('li:last-child article.ready button.ready'); return 'attached'; }],
 'the rest of a page while the browser is never idle': ['/a', async (p) => { await p.addInitScript(() => { window.requestIdleCallback = (f, o) => (o?.timeout ? setTimeout(() => f({ didTimeout: true, timeRemaining: () => 0 }), o.timeout) : 0); }); await p.goto(new URL('/cards', p.url()).href); await p.waitForFunction(() => document.querySelectorAll('.ready').length === 600); return 'attached'; }],
 'a long list needs one idle moment, not one for every few rows': ['/a', async (p) => { await p.addInitScript(() => { window.__asked = 0; window.requestIdleCallback = (f) => { window.__asked++; return setTimeout(() => f({ didTimeout: false, timeRemaining: () => 1e4 })); }; }); await p.goto(new URL('/cards', p.url()).href); await p.waitForFunction(() => document.querySelectorAll('.ready').length === 600); return `once at most: ${await p.evaluate(() => window.__asked < 2 || window.__asked)}`; }],
 'React.Children': ['/libs', async (p) => { await p.waitForSelector('#kids:not(:empty)'); return p.textContent('#kids'); }],
 'the server draws a layout once, for all pages under it': ['/a', async (p) => { await p.context().addCookies([{ name: 'who', value: `${Math.random()}`, url: p.url() }]); await p.goto(new URL('/acct/1', p.url()).href); await p.waitForTimeout(1000); for (const i of [2, 3, 1]) { await p.click(`#acct-${i}`); await p.waitForSelector(`h1:text("Account ${i}")`); } return (await p.request.get(new URL('/acct/draws', p.url()).href)).text(); }],
 // What was fetched ahead leaves out a layout that is on screen no more.
 'a page fetched ahead from under its layout, opened from elsewhere': ['/a', async (p) => { const o = []; for (const kind of ['auto', 'full']) { await p.goto(new URL('/acct/1', p.url()).href); await p.waitForTimeout(500); await p.evaluate((kind) => window.next.router.prefetch('/acct/2', { kind }), kind); await p.waitForTimeout(1000); await p.click('#to-a'); await p.waitForSelector('h1:text("A")'); await p.evaluate(() => window.next.router.push('/acct/2')); await p.waitForSelector('h1:text("Account 2")'); o.push(await p.locator('#drawn').count(), await p.locator('h1').count()); } return o.join(' '); }],
 'refresh and a server action draw the layout again': ['/acct/1', async (p) => { const o = []; for (const button of ['#acct-refresh', '#acct-save']) { await p.click('#acct-2'); await p.waitForSelector('h1:text("Account 2")'); const was = await p.textContent('#drawn'); await p.click(button); await p.waitForFunction((was) => +document.querySelector('#drawn')?.textContent > +was, was); o.push(await p.textContent('h1')); await p.click('#acct-1'); await p.waitForSelector('h1:text("Account 1")'); } return o.join(' '); }],
 'a list drawn into a library\'s own document': ['/libs', async (p) => { for (let i = 0; i < 5; i++) { await p.click('#order'); await p.waitForTimeout(100); } return p.textContent('#orders'); }],
 'a context changes the page before effects run': ['/libs', async (p) => { const o = []; for (let i = 0; i < 3; i++) { o.push(await p.locator('#panel').evaluate((x) => `${x.getAttribute('hidden')} ${x.title} ${x.seen}`)); await p.click('#fold'); await p.waitForTimeout(100); } return o.join(' | '); }],
 'an answer in many pieces is drawn together, and a click at once': ['/libs', async (p) => { await p.click('#read'); await p.waitForSelector('#answer[title]'); return `${await p.getAttribute('#answer', 'title')} ${await p.textContent('#answer')}`; }],
 'rows that measure themselves before they move': ['/libs', async (p) => { const o = []; for (let i = 0; i < 6; i++) { await p.click('#reorder'); await p.waitForTimeout(100); o.push(await p.locator('#rows').evaluate((x) => `${x.seen.toSorted()} > ${x.innerText.replace(/\s/g, '')}`)); } return o.join('\n'); }],
 'a long list that changes as it is attached': ['/a', async (p) => { await p.addInitScript(() => { const all = Object.getPrototypeOf(new Set().values()), next = all.next; window.__steps = 0; all.next = function () { window.__steps++; return next.call(this); }; }); await p.goto(new URL('/cards', p.url()).href); await p.waitForFunction(() => document.querySelectorAll('.ready').length === 600); return `each card looks at few others: ${await p.evaluate(() => window.__steps < 300 * 40 || window.__steps)}`; }],
'a press beside a long list that is half attached': ['/a', async (p) => { await p.addInitScript(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = async () => { if (!window.__on || !window.__drawn) return port2.postMessage(0); const was = window.__drawn; const b = document.querySelector('#press'); b.click(); for (let i = 0; i < 9; i++) await 0; window.__press = `${b.textContent}, rows drawn first: ${window.__drawn - was}`; }; port2.postMessage(0); }); await p.goto(new URL('/rows', p.url()).href); await p.waitForFunction(() => window.__press && window.__drawn >= 5000); await p.waitForTimeout(300); await p.click('li >> nth=4000'); return `${await p.evaluate(() => `${window.__press}, effects before refs: ${window.__early ?? 0}`)}, ${await p.textContent('li >> nth=4000')}`; }],
 'a long list whose keys change': ['/libs', async (p) => { for (let i = 0; i < 2; i++) { await p.click('#relist'); await p.waitForTimeout(100); } return p.textContent('#relisted'); }],
 'a scroll never waits for a handler': ['/libs', async (p) => { const o = []; for (let i = 0; i < 3; i++) { o.push(await p.locator('#swipe').evaluate((x) => `${['wheel', 'touchstart', 'touchmove', 'touchend'].map((type) => { const event = new Event(type, { bubbles: true, cancelable: true }); x.dispatchEvent(event); return event.defaultPrevented; })} ${x.seen.splice(0)}`)); await p.click('#swap'); await p.waitForTimeout(100); } return o.join(' | '); }],
 'an element passed on by a server component': ['/libs', async (p) => { await p.waitForSelector('#late'); await p.waitForTimeout(300); const o = await p.locator('#handed').evaluate((x) => `${x.innerText} ${[...x.children].map((y) => y.outerHTML)}`); await p.click('#passed'); await p.waitForSelector('h1:text("A")'); return o; }],
 'useTransition shows "pending" first, then draws once': ['/turns', async (p) => { const first = await onNextFrame(p, '#turn', () => { window.__rows = 0; document.querySelector('#turn').click(); }); await p.waitForSelector('#turn:has-text("idle 11 two")'); await p.waitForTimeout(200); return `${first}, then ${await p.textContent('#turn')}, ${await p.evaluate(() => window.__rows)} rows drawn`; }],
 'useOptimistic stays until a nested transition shows': ['/turns', async (p) => { await p.evaluate(() => { const b = document.querySelector('#save'); window.__seen = []; new MutationObserver(() => { if (window.__seen.at(-1) !== b.textContent) window.__seen.push(b.textContent); }).observe(b, { childList: true, subtree: true, characterData: true }); }); await p.click('#save'); await p.waitForSelector('#save:text-is("new")'); return p.evaluate(() => window.__seen.join(' > ')); }],
 'useDeferredValue shows the typed letter first': ['/turns', async (p) => { const first = await onNextFrame(p, '#found li:last-child', () => { const e = document.querySelector('#type'); e.focus(); document.execCommand('insertText', false, 'a'); }); await p.waitForFunction(() => document.querySelectorAll('#found li').length === 40); return `list "${first}", then "${await p.textContent('#found li:last-child')}"`; }],
 'props with one-letter names': ['/libs', async (p) => { const o = []; for (let i = 0; i < 3; i++) { o.push(await p.textContent('#short')); await p.click('#short'); await p.waitForTimeout(100); } return o.join(' | '); }],
 // Sorting all that wait each time a row adds one makes the time grow with the square of the rows: 90000 sorted here.
 'many rows that each tell another': ['/boxes', async (p) => { await p.evaluate(() => { window.sorted = 0; const { sort } = Array.prototype; Array.prototype.sort = function (by) { window.sorted += this.length; return sort.call(this, by); }; }); await p.click('#all'); await p.waitForSelector('#drawn:not(:empty)'); const drawn = (await p.textContent('#drawn')).split(','); return `${await p.textContent('#boxes') === '1'.repeat(300)} ${['box', 'mark'].map((x) => drawn.filter((y) => y === x).length)} ${await p.evaluate(() => window.sorted < 5000)}`; }],
};

// Changes every field on the page as a reader would, and tells which handlers heard of it, in what order.
const change = (p) => p.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('section input, section textarea, section select, section my-el')) {
    window.__log = [];
    const set = (v) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v);
    if (/checkbox|radio/.test(el.type)) el.click();
    else {
      if (el.localName === 'select') el.selectedIndex = 1 - el.selectedIndex;
      else if (el.type === 'color') set(el.value === '#000001' ? '#000002' : '#000001');
      else if (el.localName !== 'my-el' && el.type !== 'file') set(el.value === '7' ? '8' : '7');
      for (const type of ['input', 'change', 'fooBar']) el.dispatchEvent(new Event(type, { bubbles: true }));
    }
    out.push(`${el.localName} ${el.type}: ${window.__log.join(' ')}`);
  }
  return out.join('\n');
});
const attributes = (p) => p.evaluate(() => [...document.querySelectorAll('#attributes *, #slotted, my-el')].map((el) => `${el.localName} ${[...el.attributes].map((a) => `${a.name}=${a.name === 'style' ? el.style.cssText : a.value}`).sort().join(' ')} ${el.value} ${el.checked}`).join('\n'));
const eachWay = (look) => async (p) => {
  const o = [await look(p)];
  for (const press of ['#step', '#round', '#step']) { await p.click(press); await p.waitForTimeout(100); o.push(await look(p)); }
  return o.join('\n\n');
};
Object.assign(TRIES, {
 'onChange and onInput of every kind of field': ['/props', eachWay(change)],
 'attributes, styles and what a library adds to an element': ['/props', async (p) => `${await eachWay(attributes)(p)} ${await p.evaluate(() => window.__same)}`],
 'a context that goes from null to undefined': ['/props', async (p) => { const o = []; for (let i = 0; i < 6; i++) { o.push(await p.textContent('#value')); await p.click('#value'); await p.waitForTimeout(50); } return o.join(' | '); }],
});

// Data a component is given and doesn't show, such as what is in a closed drawer, holds up nothing.
// It is late until we ask for /late/open, so none of this depends on how fast anything is.
const late = (p, id) => p.request.get(new URL(`/late/open?id=${id}`, p.url()).href);
const texts = async (p, ...all) => { const o = []; for (const x of all) o.push(await p.textContent(x)); return o.join(' '); };
const counts = async (p, ...all) => { for (const x of all) { await p.click(x); await expect(p.locator(x)).toHaveText('1', { timeout: 4000 }); } return texts(p, ...all); };
const start = (kind, link) => async (p) => {
  const id = `${kind}-${Math.random()}`;
  const to = `/late/${kind}?id=${id}`;
  if (link) await p.evaluate((x) => window.next.router.push(x), to);
  else {
    // Safari can put off scripts that are here before it has painted until all of the page is, with React too.
    let release;
    const painted = new Promise((done) => { release = done; });
    await p.route(/\/_next\/static\/.*\.js/, async (r) => { await painted; await r.continue(); });
    await p.goto(new URL(to, p.url()).href, { waitUntil: 'commit' });
    await p.waitForFunction(() => performance.getEntriesByType('paint').length);
    release();
    // A press from before the scripts are here is lost, with React too.
    await p.waitForFunction(() => [...document.querySelectorAll('button')].every((x) => Object.keys(x).some((k) => k.startsWith('__reactProps$'))));
  }
  return id;
};
const LATE = {
 'late data nobody sees': async (p, open) => { const id = await open(p); const o = [await counts(p, '#layout-count', '#add', '#after')]; await late(p, id); await p.waitForTimeout(300); await p.click('#open'); o.push(await counts(p, '#cart-count'), await texts(p, '#layout-count', '#add', '#after')); return o.join(' | '); },
 'opening a drawer before its data is here': async (p, open) => { const id = await open(p); const o = [await counts(p, '#add')]; await p.click('#open'); await p.waitForTimeout(300); o.push(await p.locator('aside').count(), await texts(p, 'h1', '#open')); await late(p, id); o.push(await counts(p, '#cart-count'), await texts(p, '#add', '#open')); return o.join(' | '); },
 'a dialog opened through a context before its data is here': async (p, open) => { const id = await open(p); await p.click('#open'); await p.waitForTimeout(300); const o = [await p.locator('#overlay').count(), await p.locator('aside').count()]; await late(p, id); o.push(await counts(p, '#cart-count'), await p.locator('#overlay').count()); return o.join(' | '); },
 'a fallback above a drawer opened early': async (p, open) => { const id = await open(p); const o = [await counts(p, '#add')]; await p.click('#open'); await p.waitForSelector('#wait'); o.push(await p.isVisible('#add'), await counts(p, '#after')); await late(p, id); o.push(await counts(p, '#cart-count'), await texts(p, '#add')); return o.join(' | '); },
 'what shows until the browser is ready stays until the data is here': async (p, open) => { const id = await open(p); const o = []; await p.waitForSelector('#skeleton'); await p.waitForTimeout(300); o.push(await p.locator('#skeleton').count(), await p.locator('#ready').count()); await late(p, id); o.push(await counts(p, '#cart-count'), await p.locator('#skeleton').count()); return o.join(' | '); },
};
const KIND = ['inside', 'drawer', 'dialog', 'boundary', 'ready'];
Object.entries(LATE).forEach(([name, act], i) => {
  TRIES[`${name}, first load`] = ['/a', (p) => act(p, start(KIND[i], false))];
  TRIES[`${name}, after a link`] = ['/a', (p) => act(p, start(KIND[i], true))];
});
TRIES['a page waits for late data it shows'] = ['/a', async (p) => { const id = await start('drawn', true)(p); const o = []; for (const x of ['', '-2']) { await p.waitForTimeout(400); o.push(await p.textContent('h1')); await late(p, id + x); } await p.waitForSelector('#frame'); const o2 = await counts(p, '#add', '#cart-count', '#second-count', '#after'); return [...o, o2, await p.locator('#frame').innerText(), await p.evaluate(() => window.__log.join())].join(' | '); }];
// The page and its data are here, but for the data of one thing in it that shows: that comes last.
TRIES['HTML before the data it shows'] = ['/a', async (p) => {
  const id = Math.random();
  const { port } = new URL(p.url());
  let release;
  const released = new Promise((done) => { release = done; });
  const proxy = http.createServer((request, response) => http.get({ port, path: request.url, headers: { ...request.headers, 'accept-encoding': 'identity' } }, async (from) => {
    response.writeHead(from.statusCode, from.headers);
    for await (const chunk of from) {
      const text = `${chunk}`;
      const at = request.url.startsWith('/late/drawn') ? text.indexOf('\\"id\\":\\"second\\"') : -1;
      const cut = at < 0 ? text.length : text.lastIndexOf('<script', at);
      response.write(text.slice(0, cut));
      if (at < 0) continue;
      await released;
      response.write(text.slice(cut));
    }
    response.end();
  }));
  await new Promise((done) => proxy.listen(0, done));
  setTimeout(() => late(p, id), 300);
  setTimeout(() => late(p, `${id}-2`), 600);
  await p.goto(`http://localhost:${proxy.address().port}/late/drawn?id=${id}`, { waitUntil: 'commit' });
  await p.waitForSelector('#last');
  await p.waitForTimeout(600);
  const o = [await p.evaluate(() => `${window.__log}`), await p.locator('#frame').innerText()];
  release();
  await p.waitForFunction(() => window.__log);
  o.push(await counts(p, '#add', '#cart-count', '#second-count', '#after'), await p.locator('#frame').innerText(), await p.evaluate(() => `${window.__log} ${document.querySelector('label').htmlFor === document.querySelector('input').id}`));
  proxy.closeAllConnections();
  proxy.close();
  return o.join(' | ');
}];

// Once an action or a refresh has changed what pages show, one kept from before must not come back. A mark says when it was drawn.
const drawn = (p, id) => p.evaluate((x) => document.getElementById(x)?.dataset.drawn, id);
const redraw = async (p, press, id = 'page') => { const was = await drawn(p, id); await p.click(press); await p.waitForFunction(([x, y]) => document.getElementById(x)?.dataset.drawn !== y, [id, was]); };
const heading = (p, text) => p.waitForSelector(`h1:text-is("${text}")`);
const asked = (p) => { const all = []; p.on('request', (r) => { const h = r.headers(); if (r.isNavigationRequest() || (h.rsc && !h['next-router-prefetch'] && !h['next-router-segment-prefetch'])) all.push(new URL(r.url()).pathname); }); return all; };
for (const kind of ['set-all', 'all', 'path', 'page', 'update', 'server', 'set', 'delete', 'refresh']) TRIES[`Back after a change: ${kind}`] = ['/left/1', async (p) => {
  const o = [];
  await p.click('#left-count');
  const was = await drawn(p, 'page');
  await p.click('#right-1');
  await heading(p, 'Right 1');
  await p.click('#right-count');
  await redraw(p, `#do-${kind}`);
  o.push(await texts(p, '#right-count'));
  await p.goBack();
  await heading(p, 'Left 1');
  o.push(await texts(p, '#left', '#page', '#left-count'), await drawn(p, 'page') !== was);
  await p.click('#left-2');
  await heading(p, 'Left 2');
  o.push(await texts(p, '#left', '#page'));
  await p.goBack();
  await heading(p, 'Left 1');
  o.push(await texts(p, '#left', '#page'));
  return o.join(' | ');
}];
for (const kind of ['nothing', 'tag']) TRIES[`Back asks for nothing when nothing has changed: ${kind}`] = ['/left/1', async (p) => {
  await p.evaluate(() => scrollTo(0, 2700));
  await p.click('#right-1');
  await heading(p, 'Right 1');
  await p.click(`#do-${kind}`);
  await p.waitForSelector(`body[data-done=${kind}]`);
  await p.waitForTimeout(300);
  const all = asked(p);
  await p.goBack();
  await heading(p, 'Left 1');
  const o = [await p.evaluate(() => scrollY > 1500)];
  await p.goForward();
  await heading(p, 'Right 1');
  await p.waitForTimeout(300);
  return `${o} ${all.length} asked for`;
}];
TRIES['Back after a change asks once, and shows the page before until the answer is here'] = ['/left/1', async (p) => {
  await p.click('#right-1');
  await heading(p, 'Right 1');
  await redraw(p, '#do-set-all');
  const all = asked(p);
  let release;
  const released = new Promise((done) => { release = done; });
  await p.route(/\/left\/1/, async (r) => { await released; await r.continue(); });
  const request = p.waitForRequest(/\/left\/1/);
  await p.goBack({ waitUntil: 'commit' });
  await request;
  await p.waitForTimeout(300);
  const o = [new URL(p.url()).pathname, await texts(p, 'h1', '#right')];
  release();
  await heading(p, 'Left 1');
  o.push(await texts(p, '#left', '#page'));
  await p.goForward();
  await heading(p, 'Right 1');
  await p.goBack();
  await heading(p, 'Left 1');
  await p.waitForTimeout(300);
  return [...o, all.filter((x) => x === '/left/1').length, all.includes('/right/1')].join(' | ');
}];
TRIES['a link right after a change'] = ['/right/1', async (p) => {
  await p.route(/\/right\/1/, async (r) => { if (r.request().method() === 'POST') await r.continue(); }); // The page on screen is not drawn again in time.
  // React has the page drawn again in the action's answer. Raptor asks for it then, and the action is over once that is here.
  const again = p.waitForRequest((r) => r.method() === 'GET' && r.headers().rsc && !r.headers()['next-router-prefetch'] && new URL(r.url()).pathname === '/right/1');
  await p.click('#do-set-all');
  await Promise.race([again, p.waitForSelector('body[data-done=set-all]')]);
  await p.waitForTimeout(300);
  await p.click('#right-count');
  await p.click('#right-2');
  await heading(p, 'Right 2');
  return texts(p, '#right', '#page', '#right-count');
}];
TRIES['parallel routes after a change'] = ['/sides', async (p) => {
  await p.click('#sides-in');
  await heading(p, 'Sides in');
  await redraw(p, '#do-set-all');
  const o = [await texts(p, '#page', '#side')];
  await p.goBack();
  await heading(p, 'Sides');
  o.push(await texts(p, '#page', '#side'));
  await redraw(p, '#do-refresh');
  await p.goForward();
  await heading(p, 'Sides in');
  o.push(await texts(p, '#page', '#side'));
  return o.join(' | ');
}];
TRIES['a photo over a list after a change'] = ['/pics', async (p) => {
  const look = async () => `${await p.locator('h1').allTextContents()} ${await texts(p, '#page')} ${await p.locator('#in-pic').allTextContents()}`;
  await p.click('#pic');
  await p.waitForSelector('#in-pic');
  await redraw(p, '#do-set-all');
  const o = [await look()];
  await p.goBack();
  await p.waitForSelector('#in-pic', { state: 'detached' });
  o.push(await look());
  await redraw(p, '#do-refresh');
  await p.goForward();
  await p.waitForFunction(() => location.pathname === '/pics/1' && (document.querySelector('#in-pic') || document.querySelector('h1').textContent === 'Pic'));
  o.push(await look());
  return o.join(' | ');
}];
// Code and data that come late to something with no Suspense above it: the page stays, and shows it once it is here.
const gate = async (p, name, how = 'open') => { await p.waitForFunction((x) => window.__gates?.[x], name); await p.evaluate(([x, y]) => window.__gates[x][y](), [name, how]); await p.waitForTimeout(200); };
const shown = async (p) => `${await p.locator('h1').innerText()}: ${(await p.locator('main').innerText()).replace(/\s+/g, ' ')}`;
for (const [way, names] of Object.entries({ late: ['late'], lazy: ['lazy'], data: ['data'], both: ['late', 'other'], gently: ['late'], deferred: ['late'] })) {
  TRIES[`late with nothing above it: ${way}`] = ['/bare', async (p) => { const o = []; await p.click('#layout-count'); await p.fill('#field', 'typed'); await p.evaluate((x) => document.querySelector(x).click(), `#flip-${way}`); await p.waitForTimeout(200); o.push(await shown(p)); for (const name of names) await gate(p, name); await p.waitForSelector(`#${names.at(-1)}`); o.push(await shown(p), await p.evaluate(() => `${document.activeElement.id} ${document.activeElement.value}`), await p.textContent('#layout-count')); await p.click(`#flip-${way}`); await p.waitForTimeout(200); o.push(await shown(p), await p.evaluate(() => `${window.__log}`)); return o.join(' | '); }];
}
Object.assign(TRIES, {
 'late with nothing above it: taken away first': ['/bare', async (p) => { const o = []; for (const way of ['late', 'data']) { await p.click(`#flip-${way}`); await p.waitForTimeout(100); await p.click(`#flip-${way}`); await p.waitForTimeout(100); o.push(await shown(p)); await gate(p, way); o.push(await shown(p)); await p.click(`#flip-${way}`); await p.waitForTimeout(200); o.push(await shown(p)); } return o.join(' | '); }],
 'late with nothing above it: a row that was there': ['/bare', async (p) => { const o = []; await p.click('#flip-new'); await p.click('#row-b'); await p.click('#flip-row'); await p.waitForTimeout(200); o.push(await shown(p)); await p.click('#flip-turn'); await gate(p, 'row'); await p.waitForSelector('#row-b:text("new")'); o.push(await shown(p)); await p.click('#row-b'); await p.click('#flip-turn'); o.push(await shown(p), await p.evaluate(() => `${window.__log}`)); return o.join(' | '); }],
 'late with nothing above it: a new row': ['/bare', async (p) => { const o = []; await p.click('#flip-row'); await p.waitForTimeout(200); o.push(await shown(p)); await gate(p, 'row'); await p.waitForSelector('#row-b:text("new")'); o.push(await shown(p)); await p.click('#flip-turn'); o.push(await shown(p)); return o.join(' | '); }],
 'late code that fails reaches error.js': ['/bare/caught', async (p) => { await p.click('#flip-late'); await gate(p, 'late', 'fail'); return p.textContent('#err'); }],
 'late code that fails and nothing catches': ['/bare', async (p) => { await p.click('#flip-late'); await gate(p, 'late', 'fail'); await p.waitForSelector('text=load'); await p.waitForTimeout(400); return (await p.locator('body').innerText()).replace(/\s+/g, ' '); }],
 'late code under a loading.js': ['/bare/loading', async (p) => { const o = []; await p.fill('#field', 'typed'); await p.click('#flip-late'); await p.waitForSelector('#loading'); o.push(await p.isVisible('main')); await gate(p, 'late'); await p.waitForSelector('#late'); return [...o, await shown(p), await p.inputValue('#field'), await p.locator('#loading').count()].join(' | '); }],
 'late code on the page from the start': ['/bare/first', async (p) => { const o = [await shown(p)]; await gate(p, 'late'); await p.click('#after'); return [...o, await shown(p), await p.textContent('#after')].join(' | '); }],
 'a link to a page with late code': ['/', async (p) => { await p.click('#layout-count'); await p.click('#to-first'); await gate(p, 'late'); await p.waitForSelector('#late'); await p.click('#after'); const o = [await shown(p), await p.textContent('#after'), await p.textContent('#layout-count')]; await p.goBack(); await p.waitForSelector('h1:text("Home")'); return o.join(' | '); }],
});

// What Raptor doesn't do. A test here must fail, so it tells us when it starts to work.
const MISSING = ['View transitions'];

for (const [name, [address, act, waitUntil = 'load', options]] of Object.entries(TRIES)) {
  test(name, async ({ browser }) => {
    test.fail(MISSING.includes(name));
    const tried = await Promise.allSettled(ORIGINS.map(async (origin) => {
      const context = await browser.newContext(options);
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(origin + address, { waitUntil });
      if (waitUntil === 'load') await page.waitForTimeout(500);
      const result = String(await act(page));
      await context.close();
      return { result, errors };
    }));
    // Which of the two could not finish, or both: then the browser or the page is the reason.
    const stuck = tried.flatMap(({ reason }, i) => (reason ? [`${KINDS[i]}: ${reason.message}`] : []));
    if (stuck.length) throw new Error(`Could not finish with ${stuck.join('\n\n')}`, { cause: tried.find((t) => t.reason).reason });
    const [react, raptor] = tried.map((t) => t.value);
    expect(raptor.result, 'Raptor does what React does').toBe(react.result);
    expect(raptor.errors.length, `errors in Raptor: ${raptor.errors.join('; ')}`).toBeLessThanOrEqual(react.errors.length);
  });
}

// Only Raptor: Safari can hold back the start of a page until the rest is here, and React then shows no loading screen.
// So here it always is held back, and late until we ask for it. None of this depends on how fast anything is.
test('loading screen of a page fetched ahead from under its layout, opened from elsewhere', async ({ page }) => {
  page.setDefaultTimeout(8000);
  const id = `acct-${Math.random()}`;
  const to = `/acct/2?id=${id}`;
  await page.goto(`${ORIGINS[KINDS.indexOf('raptor')]}/acct/1`);
  await page.waitForFunction(() => window.next?.router);
  const asked = page.waitForRequest((request) => request.url().includes(id) && !!request.headers()['next-router-prefetch']);
  await page.evaluate((to) => window.next.router.prefetch(to), to);
  const ahead = await asked;
  expect(ahead.headers()['next-router-state-tree'], 'it leaves the layout out').toContain('acct');
  await (await ahead.response()).finished();
  await page.click('#to-a');
  await page.waitForSelector('h1:text("A")');
  await page.route((url) => url.href.includes(id), async (route) => (route.request().headers()['next-router-prefetch'] ? route.continue() : route.fulfill({ response: await route.fetch() })));
  await page.evaluate((to) => window.next.router.push(to), to);
  await page.waitForSelector('#acct-loading');
  expect(await page.locator('#drawn').count(), 'in its layout').toBe(1);
  await late(page, id);
  await page.waitForSelector('h1:text("Account 2")');
  expect(await page.locator('#drawn, #acct-loading, h1').count()).toBe(2);
});
