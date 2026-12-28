// What Raptor changes in Next, what a page weighs, and that `next dev` still works.
import { expect, test } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { DEV_PORT, KINDS, NEXT, NEXT_VERSION, RAPTOR, WEBPACK_PORT, run, siteOf } from './sites.mjs';
import { markedSearch } from '../src/mark.js';

const filesIn = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));

/** The JavaScript an average page of a built site loads, in KB gzipped. */
function weigh(site) {
  const build = path.join(site, '.next');
  const pages = filesIn(path.join(build, 'server/app')).filter((file) => file.endsWith('.html'));
  const weights = pages.map((page) => {
    const scripts = [...readFileSync(page, 'utf8').matchAll(/<script[^>]*src="\/_next\/(static\/[^"?]+\.js)[^>]*>/g)];
    const files = new Set(scripts.filter(([tag]) => !/nomodule/i.test(tag)).map(([, file]) => decodeURIComponent(file)));
    return [...files].reduce((sum, file) => sum + gzipSync(readFileSync(path.join(build, file)), { level: 9 }).length, 0);
  });
  return weights.reduce((a, b) => a + b, 0) / weights.length / 1000;
}

test('--restore puts Next back, also after two installs', () => {
  const site = mkdtempSync(path.join(os.tmpdir(), 'raptor-restore-'));
  const original = path.join(siteOf('react'), 'node_modules/next');
  const next = path.join(site, 'node_modules/next');
  try {
    cpSync(path.join(siteOf('react'), 'package.json'), path.join(site, 'package.json'));
    cpSync(original, next, { recursive: true });
    run(site, 'node', RAPTOR);
    const once = readFileSync(path.join(next, 'dist/client/raptor.js'), 'utf8');
    run(site, 'node', RAPTOR);
    expect(readFileSync(path.join(next, 'dist/client/raptor.js'), 'utf8') === once, 'a second install makes the same file').toBe(true);
    // An older Raptor replaced this one too.
    const other = path.join(next, 'dist/client/components/redirect-boundary');
    const manifest = path.join(next, 'package.json');
    const { imports, ...pkg } = JSON.parse(readFileSync(manifest, 'utf8'));
    writeFileSync(manifest, JSON.stringify({ ...pkg, imports: { ...imports, '#raptor/client/components/redirect-boundary': {} } }));
    cpSync(`${other}.js`, `${other}.next.js`);
    writeFileSync(`${other}.js`, "module.exports = require('#raptor/client/components/redirect-boundary');");
    writeFileSync(`${other}.raptor.js`, '');
    run(site, 'node', RAPTOR);
    expect(readFileSync(`${other}.js`, 'utf8')).not.toContain('raptor');
    run(site, 'node', RAPTOR, '--restore');
    const hash = (file) => createHash('sha1').update(path.basename(file) === 'package.json' ? JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) : readFileSync(file)).digest('hex');
    const changed = filesIn(original).filter((file) => hash(file) !== hash(path.join(next, path.relative(original, file))));
    expect(changed).toEqual([]);
    expect(filesIn(next).length, 'and leaves nothing behind').toBe(filesIn(original).length);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test('stays off a site with Cache Components', () => {
  const site = mkdtempSync(path.join(os.tmpdir(), 'raptor-cache-'));
  const next = path.join(site, 'node_modules/next');
  const install = () => spawnSync('node', [RAPTOR], { cwd: site, encoding: 'utf8' });
  try {
    cpSync(path.join(siteOf('react'), 'node_modules'), path.join(site, 'node_modules'), { recursive: true });
    writeFileSync(path.join(site, 'package.json'), '{}');
    writeFileSync(path.join(site, 'next.config.ts'), 'const on: boolean = true;\nexport default { cacheComponents: on, partialPrefetching: false };');
    const before = filesIn(next).length;
    const { status, stderr } = install();
    expect(status).toBe(1);
    expect(stderr).toContain("doesn't support Cache Components");
    expect(filesIn(next).length).toBe(before);
    writeFileSync(path.join(site, 'next.config.ts'), 'export default {};');
    expect(install().status).toBe(0);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test('takes a newer Next put over the old one', () => {
  const site = mkdtempSync(path.join(os.tmpdir(), 'raptor-over-'));
  const next = path.join(site, 'node_modules/next');
  try {
    writeFileSync(path.join(site, 'package.json'), '{}');
    cpSync(path.join(siteOf('react'), 'node_modules/next'), next, { recursive: true });
    run(site, 'node', RAPTOR);
    const file = path.join(next, 'dist/esm/client/components/client-segment.js');
    writeFileSync(file, `${readFileSync(file.replace('.js', '.next.js'), 'utf8')}\nexport const ClientSegmentNew = 'from the newer Next';\n`);
    run(site, 'node', RAPTOR);
    expect(readFileSync(path.join(next, 'dist/client/raptor.js'), 'utf8')).toContain('from the newer Next');
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test('goes on Next 16.5 and newer, and says when it is new to it', () => {
  const site = mkdtempSync(path.join(os.tmpdir(), 'raptor-version-'));
  const next = path.join(site, 'node_modules/next');
  const manifest = path.join(next, 'package.json');
  const call = (version) => {
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), version }));
    const { status, stdout, stderr } = spawnSync('node', [RAPTOR], { cwd: site, encoding: 'utf8' });
    return `${status} ${stdout}${stderr}`;
  };
  try {
    writeFileSync(path.join(site, 'package.json'), '{}');
    cpSync(path.join(siteOf('react'), 'node_modules/next'), next, { recursive: true });
    const same = /^16\.5\./.test(NEXT_VERSION);
    for (const old of ['15.9.9', '16.4.9']) expect(call(old)).toMatch(/^1 Raptor needs Next 16\.5 or newer/);
    expect(call('16.5.3')).toMatch(/^0 Raptor is in/);
    expect(call('16.5.99')).toMatch(same ? /^0 Raptor hasn't been tested with Next 16\.5\.99/ : /^0 Next 16\.5\.99 changed files/);
    expect(call('17.0.0'), 'also with Raptor in already').toMatch(same ? /^0 Raptor hasn't been tested with Next 17/ : /^0 Next 17\.0\.0 changed files/);
    // As if a package manager had put a newer Next over the old one.
    writeFileSync(path.join(next, 'dist/esm/client/components/layout-router.js'), 'export default 1;');
    expect(call('16.5.99')).toMatch(/^0 Next 16\.5\.99 changed files/);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test("marks a request as Next's own router does", async () => {
  const from = createRequire(path.join(siteOf('react'), 'node_modules/next/package.json'));
  const { setCacheBustingSearchParam } = from('./dist/client/components/router-reducer/set-cache-busting-search-param.js');
  const { hexHash } = from('./dist/shared/lib/hash.js');
  const real = globalThis.crypto;
  const use = (value) => Object.defineProperty(globalThis, 'crypto', { value, configurable: true });
  const some = (value) => (Math.random() < 0.5 ? value : undefined);
  const searches = ['', '?', '?a=1', '?a=1&_rsc=old&b=%20', '?_rsc=old', '?_rsc', '?x&&y=é', '?q=a+b'];
  try {
    // Without `subtle`, as on a site that isn't on HTTPS.
    for (const crypto of [real, {}]) {
      use(crypto);
      for (let i = 0; i < 2000; i++) {
        const all = {
          rsc: '1', 'next-router-prefetch': some('1'), 'next-router-segment-prefetch': some(`/_tree/${i}`),
          'next-router-state-tree': some(encodeURIComponent(JSON.stringify(['é', { children: [`${Math.random()}`, {}] }]))), 'next-url': some(`/a/${Math.random()}`),
        };
        const headers = Object.fromEntries(Object.entries(all).filter(([, value]) => value));
        const [theirs, ours] = [0, 1].map(() => new URL(`https://a.test/page${searches[i % searches.length]}`));
        await setCacheBustingSearchParam(theirs, headers);
        ours.search = await markedSearch(ours.search, headers, hexHash);
        if (ours.href !== theirs.href) expect(ours.href, JSON.stringify(headers)).toBe(theirs.href);
      }
    }
  } finally {
    use(real);
  }
});

test('a site builds with webpack too, with styles that come later and no Next router', async ({ page }) => {
  test.slow();
  const site = mkdtempSync(path.join(os.tmpdir(), 'raptor-webpack-'));
  let server;
  try {
    cpSync(siteOf('raptor'), site, { recursive: true, filter: (file) => file !== path.join(siteOf('raptor'), '.next') });
    run(site, 'node', NEXT, 'build', '--webpack');
    expect.soft(weigh(site), "Next's router is about 40 KB more").toBeLessThan(60);

    const origin = `http://localhost:${WEBPACK_PORT}`;
    server = spawn('node', [NEXT, 'start', '--port', String(WEBPACK_PORT)], { cwd: site, stdio: 'ignore' });
    await expect.poll(() => fetch(`${origin}/css`).then((r) => r.status, () => 0), { timeout: 40_000 }).toBe(200);
    await page.goto(`${origin}/css`);
    const shared = page.locator('#shared');
    await expect(shared).toHaveCSS('color', 'rgb(1, 1, 1)');
    // Fetched on a press: its CSS module, its global styles, and those win over the page's own.
    await page.click('#more');
    await expect(page.locator('#late')).toHaveCSS('color', 'rgb(2, 2, 2)');
    await expect(page.locator('#late')).toHaveCSS('background-color', 'rgb(2, 2, 2)');
    await expect(shared).toHaveCSS('color', 'rgb(2, 2, 2)');
    // The next page's styles come after those, and stay, as with React.
    await page.click('#to-next');
    await expect(page.locator('#styled')).toHaveCSS('color', 'rgb(3, 3, 3)');
    await expect(shared).toHaveCSS('color', 'rgb(3, 3, 3)');
    await page.goBack();
    await page.click('#more');
    await expect(page.locator('#late')).toHaveCSS('color', 'rgb(2, 2, 2)');
    await expect(shared).toHaveCSS('color', 'rgb(3, 3, 3)');
    expect(await page.locator('link[rel=stylesheet]').count(), 'each file once').toBe(3);
  } finally {
    server?.kill();
    rmSync(site, { recursive: true, force: true });
  }
});

test('a page loads less JavaScript than the limit', () => {
  const [react, raptor] = KINDS.map((kind) => weigh(siteOf(kind)));
  console.log(`An average page: ${react.toFixed(1)} KB with React, ${raptor.toFixed(1)} KB with Raptor.`);
  expect(react, 'the React site is still a fair comparison').toBeGreaterThan(130);
  expect(raptor, 'raise this only on purpose').toBeLessThan(47);
});

test('next dev runs and shows an edit without losing state', async ({ page }) => {
  const site = siteOf('raptor');
  const file = path.join(site, 'app/(main)/a/page.js');
  const source = readFileSync(file, 'utf8');
  const server = spawn('node', [NEXT, 'dev', '--port', String(DEV_PORT)], { cwd: site, stdio: 'ignore' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await expect.poll(() => fetch(`http://localhost:${DEV_PORT}/a`).then((r) => r.status, () => 0), { timeout: 40_000 }).toBe(200);
    await page.goto(`http://localhost:${DEV_PORT}/a`);
    await expect(async () => {
      await page.click('#layout-count');
      expect(Number(await page.textContent('#layout-count'))).toBeGreaterThan(0);
    }).toPass({ timeout: 15_000 });
    const count = await page.textContent('#layout-count');
    writeFileSync(file, source.replace('<h1>A</h1>', '<h1>Edited</h1>'));
    await expect(page.locator('h1')).toHaveText('Edited', { timeout: 15_000 });
    expect(await page.textContent('#layout-count')).toBe(count);
    expect(errors).toEqual([]);
  } finally {
    writeFileSync(file, source);
    server.kill();
  }
});
