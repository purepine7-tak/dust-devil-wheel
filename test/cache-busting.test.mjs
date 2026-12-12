import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('index.html：src のすべての JS が import map で版番号付きに読み替えられる', () => {
  const importMap = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const files = readdirSync(new URL('../src/', import.meta.url)).filter((f) => f.endsWith('.js'));
  for (const file of files) {
    assert.match(importMap.imports[`./src/${file}`] ?? '', new RegExp(`^\\./src/${file}\\?v=\\d+$`), file);
  }
});

test('index.html：版番号はすべて同じ（一部だけ古い版が混ざらない）', () => {
  const versions = new Set([...html.matchAll(/\?v=(\d+)/g)].map((m) => m[1]));
  assert.equal(versions.size, 1, [...versions].join(', '));
});
