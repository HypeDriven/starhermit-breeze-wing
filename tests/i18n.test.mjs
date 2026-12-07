// Localization coverage: every English key the engine client (native/*.ts)
// and the content use is translated in every locale (en-GB → en-US, es-ES →
// es-419, fr-CA → fr-FR inherit), placeholders and markup survive, no table
// keeps a key nothing uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { codeKeys, audit } from './i18n-common.mjs';
import { THEMES, LESSONS, CHALLENGES, PRACTICE_PRESETS, ACHIEVEMENTS, JOURNEY, BIRDS, ROOSTS, SECRET_TRIALS,
  scoreChaseContent, dailyContent, weeklyContent, weekendContent } from '../js/content.js';

const ROOT = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const STRINGS = JSON.parse(read('assets/strings.json'));

export function usedKeys() {
  const keys = new Set();
  for (const f of readdirSync(new URL('native/', ROOT)).filter((n) => n.endsWith('.ts'))) codeKeys(read(`native/${f}`)).forEach((k) => keys.add(k));
  for (const t of Object.values(THEMES)) keys.add(t.name);
  for (const l of LESSONS) { keys.add(l.name); keys.add(l.lesson.prompt); keys.add(l.lesson.goalText); }
  for (const c of CHALLENGES) { keys.add(c.name); keys.add(c.blurb); }
  for (const p of PRACTICE_PRESETS) { keys.add(p.name); keys.add(p.difficulty); }
  keys.add(scoreChaseContent('x').name);
  for (const a of ACHIEVEMENTS) { keys.add(a.name); keys.add(a.desc); }
  for (const item of [...BIRDS, ...ROOSTS]) keys.add(item.name);
  for (const cfg of [...SECRET_TRIALS, weeklyContent('2026-01-05'),
    ...['02', '09', '16'].map(day => weekendContent(`2026-01-${day}`))]) {
    keys.add(cfg.name);
    if (cfg.blurb) keys.add(cfg.blurb);
  }
  ['3', '2', '1'].forEach((k) => keys.delete(k));
  for (const k of [...keys]) if (k.startsWith('starhermit.')) keys.delete(k);
  return [...keys].sort();
}

test('ships the nine StarHermit locales', () => {
  assert.deepEqual(Object.keys(STRINGS).sort(), ['en-US', 'es-419', 'de-DE', 'fr-FR', 'pt-BR', 'it-IT', 'en-GB', 'es-ES', 'fr-CA', 'fr-BE', 'de-BE', 'en-SG', 'en-HK', 'en-BQ', 'es-CO', 'de-IT', 'fr-IT', 'es-CL', 'es-AR', 'es-EC', 'ja-JP', 'nl-BE', 'zh-SG', 'ms-SG', 'ta-SG', 'zh-HK', 'yue-HK', 'nl-NL', 'fi-FI', 'sv-FI', 'et-EE', 'id-ID', 'de-BR', 'vi-VN', 'da-DE', 'eu-FR', 'ca-FR', 'oc-FR', 'sl-IT', 'ca-IT', 'oc-IT', 'ca-ES', 'eu-ES', 'ru-FI', 'gl-ES', 'ru-EE', 'su-ID', 'lb-BE', 'co-FR', 'fur-IT', 'bew-ID', 'km-VN'].sort());
});

test('found the keys in code', () => assert.ok(usedKeys().length > 150, String(usedKeys().length)));

test('every used key is translated in every locale; placeholders and markup intact; no unused keys', () => {
  assert.deepEqual(audit(STRINGS, usedKeys()), []);
});

