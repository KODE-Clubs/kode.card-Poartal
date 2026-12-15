// Browser test of the real portal: accessibility scan of the main screens plus the keyboard and
// language behaviour people depend on. Needs a running portal and an Admin account:
//
//   BASE_URL=http://127.0.0.1:5173 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run test:e2e
//
// CHROME_PATH may point at an installed Chrome; otherwise Playwright's own Chromium is used
// (`npx playwright install chromium`).
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const axeSource = (await import('node:fs')).readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const base = (process.env.BASE_URL ?? 'http://127.0.0.1').replace(/\/$/, '');
const email = process.env.ADMIN_EMAIL; const password = process.env.ADMIN_PASSWORD;
if (!email || !password) { console.info('Skipping browser tests: set ADMIN_EMAIL and ADMIN_PASSWORD.'); process.exit(0); }

let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] }); });
after(async () => { await browser?.close(); });

async function open({ width = 1440, height = 900, scheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  return { context, page };
}
async function signIn(page) {
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', password);
  await page.click('button.login-button');
  await page.waitForSelector('.app-shell');
}
async function violations(page) {
  await page.evaluate(axeSource);
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] })).violations.map((v) => `${v.id}: ${v.nodes.length} element(s), e.g. ${v.nodes[0].target.join(' ')}`));
}

for (const scheme of ['light', 'dark']) {
  test(`sign-in page has no accessibility violations (${scheme}, desktop and phone)`, async () => {
    for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const { context, page } = await open({ ...size, scheme });
      assert.deepEqual(await violations(page), [], `${scheme} ${size.width}px`);
      await context.close();
    }
  });
  test(`every screen the Admin can reach is free of accessibility violations (${scheme})`, async () => {
    const { context, page } = await open({ scheme });
    await signIn(page);
    const names = await page.$$eval('.side-nav .nav-item', (els) => els.map((e) => e.textContent.trim()));
    assert.ok(names.length >= 8, 'the Admin sees every page');
    for (const name of names) {
      await page.locator('.side-nav .nav-item', { hasText: name }).first().click();
      await page.waitForTimeout(500);
      assert.deepEqual(await violations(page), [], `${scheme}: ${name}`);
    }
    await context.close();
  });
}

test('the page works with the keyboard: skip link, dialog focus trap, Escape, focus returns', async () => {
  const { context, page } = await open();
  await signIn(page);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'skip-link');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'main');

  const opener = page.locator('.footer button', { hasText: /contact support/i });
  await opener.focus();
  await opener.press('Enter');
  await page.waitForSelector('[role=dialog]');
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')), `Tab ${i + 1} left the dialog`);
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('[role=dialog]', { state: 'detached' });
  assert.ok(await page.evaluate(() => document.activeElement?.textContent?.match(/contact support/i)), 'focus went back to the button that opened it');
  await context.close();
});

test('switching to Arabic sets the language and the Arabic font, and English restores it', async () => {
  const { context, page } = await open();
  await page.locator('.language-switch button').last().click();
  // The layout deliberately stays left-to-right in Arabic (see the note in lib/i18n.tsx).
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'ar');
  assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /Kufi/);
  await page.locator('.language-switch button').first().click();
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  await context.close();
});

test('nothing on the phone layout scrolls sideways', async () => {
  const { context, page } = await open({ width: 390, height: 844 });
  await signIn(page);
  for (const name of await page.$$eval('.side-nav .nav-item', (els) => els.map((e) => e.textContent.trim()))) {
    await page.click('.open-menu');
    await page.locator('.side-nav .nav-item', { hasText: name }).first().click();
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `${name} overflows by ${overflow}px`);
  }
  await context.close();
});
