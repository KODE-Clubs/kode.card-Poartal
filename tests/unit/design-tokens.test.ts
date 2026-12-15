import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/// Guards the portal's look against regressions that nobody would notice in a code review: a
/// "small tweak" to a colour that quietly drops text below WCAG AA, or a 9px label on an admin
/// screen. The numbers come from the real stylesheets, so they cannot drift from what ships.

const read = (path: string) => readFileSync(new URL(`../../apps/web/src/${path}`, import.meta.url), 'utf8');
const styles = read('styles.css');

function tokens(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})[0-9a-fA-F]{0,2}\s*;/g)].map((m) => [m[1]!, m[2]!]));
}
const light = tokens(styles.slice(styles.indexOf(':root {'), styles.indexOf('@media (prefers-color-scheme: dark)')));
const darkStart = styles.indexOf(":root[data-theme='dark']");
const dark = { ...light, ...tokens(styles.slice(darkStart, styles.indexOf('}', darkStart))) };

const channel = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255); };
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

const TEXT_PAIRS: Array<[string, string]> = [
  ['text', 'surface'], ['text', 'bg'], ['text-soft', 'surface'], ['text-muted', 'surface'], ['text-muted', 'bg'], ['text-muted', 'surface-3'],
  ['on-navy', 'navy-soft'], ['accent-ink', 'accent-soft'], ['ok-ink', 'ok-soft'], ['danger-ink', 'danger-soft'], ['info-ink', 'info-soft'], ['warn-ink', 'warn-soft'], ['blue-ink', 'surface'],
];

for (const [name, palette] of [['light', light], ['dark', dark]] as const) {
  test(`${name} theme: every text colour is at least 4.5:1 on the surface it sits on`, () => {
    for (const [fg, bg] of TEXT_PAIRS) {
      assert.ok(palette[fg] && palette[bg], `token missing: ${fg} or ${bg}`);
      const ratio = contrast(palette[fg]!, palette[bg]!);
      assert.ok(ratio >= 4.5, `${fg} on ${bg} is ${ratio.toFixed(2)}:1 in the ${name} theme (needs 4.5:1)`);
    }
  });
  test(`${name} theme: the keyboard focus ring is at least 3:1 against the page`, () => {
    for (const bg of ['bg', 'surface']) assert.ok(contrast(palette['focus']!, palette[bg]!) >= 3, `focus on ${bg}`);
  });
}

// (staff-card-preview.css is left out on purpose: it draws a scaled picture of the printed card.)
test('no screen sets text below 12px (admin tables used to run at 8 and 9px)', () => {
  for (const file of ['styles.css', 'auth.css', 'rtl.css', 'components/card-preview-dialog.css', 'pages/admin-dashboard.css', 'pages/admin-card-colors.css']) {
    const small = [...read(file).matchAll(/font(?:-size)?:[^;}]*?(?<![\d.])(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1])).filter((px) => px < 12);
    assert.deepEqual(small, [], `${file} sets text smaller than 12px`);
  }
});

test('the portal loads no fonts from the internet: it must work on an office network', () => {
  assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(styles));
  assert.ok(!/fonts\.googleapis\.com/.test(readFileSync(new URL('../../apps/web/index.html', import.meta.url), 'utf8')));
});
