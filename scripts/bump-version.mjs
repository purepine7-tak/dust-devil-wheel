// index.html の版番号（?v=...）を、今の日時（YYYYMMDDHHmm）にまとめて書き換える。デプロイの前に実行する
// 使い方：node scripts/bump-version.mjs

import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../index.html', import.meta.url);

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const version = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}`;

const html = readFileSync(FILE, 'utf8');
const updated = html.replace(/\?v=\d+/g, `?v=${version}`);
if (updated === html) {
  console.error('index.html に版番号（?v=数字）が見つからないか、すでに同じ版番号です');
  process.exit(1);
}
writeFileSync(FILE, updated);
console.log(`版番号を ${version} にしました`);
