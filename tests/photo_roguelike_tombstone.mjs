// ハウス・グランプリの旧 Web 版の公開終了(2026-12-31)を、実ブラウザで確かめる。
//
// 前の版(git の OLD)を開いて Service Worker に一式を保存させてから、今のファイルに差し替えて開き直し、
//   - 公開終了の告知が出る / 保存した一式が消える / Service Worker の登録が消える / 電波なしで遊べない
//   - 同じサイトのほかのアプリの保存領域と、遊んだ記録(IndexedDB の house-gp・localStorage)は残る
// を見る。
//
// 使い方: CHROMIUM_PATH=... node tests/photo_roguelike_tombstone.mjs [--mutate]
//   --mutate は墓標とページを7通りに壊して、それぞれで検査が落ちることを確かめる。

import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OLD = 'ed57307';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };

const tmp = mkdtempSync(join(tmpdir(), 'hgp-tomb-'));
const tar = execFileSync('git', ['archive', '--format=tar', OLD, 'photo-roguelike'], { cwd: ROOT, maxBuffer: 1 << 30 });
execFileSync('tar', ['-xf', '-', '-C', '.'], { cwd: tmp, input: tar });

const NEW_PAGE = readFileSync(join(ROOT, 'photo-roguelike/index.html'), 'utf8');
const NEW_SW = readFileSync(join(ROOT, 'photo-roguelike/sw.js'), 'utf8');
const same = (s) => s;
const noScript = (h) => h.replace(/<script>[\s\S]*?<\/script>/, '');
const NO_SW = null; // sw.js が届かない(告知を開いた直後に電波が切れた)
const CASES = [['通常: 墓標だけで消える', same, noScript], ['通常: sw.js が届かなくてもページだけで消える', NO_SW, same], ['通常: 両方(公開する形)', same, same]];
const MUTATE = process.argv.includes('--mutate');
if (MUTATE) CASES.splice(0, CASES.length,
  ['変異: 墓標が名前を見ずに全部消す', (s) => s.replace("k.startsWith('house-gp-')", 'true'), noScript],
  ['変異: 墓標が保存した一式を消さない', (s) => s.replace('caches.delete(k)', 'k'), noScript],
  ['変異: 墓標が登録を解除しない', (s) => s.replace('await self.registration.unregister();', ''), noScript],
  ['変異: ページの処理を CSP が止める', NO_SW, (h) => h.replace(/script-src 'sha256-/, "script-src 'sha256-x")],
  ['変異: ページが名前を見ずに全部消す', NO_SW, (h) => { const t = h.replace("k.startsWith('house-gp-')", 'true'); return t.replace(/script-src '[^']+'/, "script-src 'unsafe-inline'"); }],
  ['変異: 墓標が鑑定のモデルを残す', (s) => s.replace(" || k === 'transformers-cache'", ''), noScript],
  ['変異: ページが遊んだ記録を消す', NO_SW, (h) => h.replace('<script>', "<script>indexedDB.deleteDatabase('house-gp');").replace(/script-src '[^']+'/, "script-src 'unsafe-inline'")]);

let dir = tmp;
let dropSw = false;
const server = createServer((req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p.endsWith('/')) p += 'index.html';
  if (dropSw && p.endsWith('/sw.js')) { req.socket.destroy(); return; }
  try {
    const body = p === '/other.html' ? '<!doctype html><title>other</title>' : readFileSync(join(dir, p));
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(body);
  } catch { res.writeHead(404); res.end('nf'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });

async function until(fn, ms) {
  const end = Date.now() + ms;
  for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 200)); }
}

/** 遊んだ記録(IndexedDB の house-gp)に入っている物の数。無ければ 0(無い時に作らない) */
const dbKeys = (page) => page.evaluate(async () => {
  if (!(await indexedDB.databases()).some((d) => d.name === 'house-gp')) return 0;
  const db = await new Promise((res, rej) => { const r = indexedDB.open('house-gp'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const n = await new Promise((res) => { if (![...db.objectStoreNames].includes('kv')) return res(0); const r = db.transaction('kv').objectStore('kv').count(); r.onsuccess = () => res(r.result); r.onerror = () => res(0); });
  db.close(); return n;
});

async function run(changeSw, changePage) {
  const fails = [];
  dropSw = false;
  const ok = (c, name, extra = '') => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!c) fails.push(name); };
  const ctx = await browser.newContext();
  const state = (page) => page.evaluate(async () => ({ caches: await caches.keys(), regs: (await navigator.serviceWorker.getRegistrations()).length, saved: localStorage.getItem('tomb-test') }));
  dir = tmp;
  const game = await ctx.newPage();
  await game.goto(`${BASE}/photo-roguelike/`);
  const other = await ctx.newPage();
  await other.goto(`${BASE}/other.html`);
  const stored = await until(async () => (await state(other)).caches.some((k) => k.startsWith('house-gp-')) && await game.evaluate(() => !!navigator.serviceWorker.controller), 90000);
  ok(stored, '準備: 前の版が一式を保存して動いている');
  await other.evaluate(async () => { await (await caches.open('mawari-tower-test')).put('/x', new Response('x')); await (await caches.open('transformers-cache')).put('/m', new Response('m')); localStorage.setItem('tomb-test', '記録'); });
  ok(await until(async () => (await dbKeys(other)) > 0, 10000), '準備: 前の版が遊んだ記録を保存している');
  await ctx.setOffline(true);
  await game.reload();
  ok((await game.title()) === 'ハウス・グランプリ', '準備: 前の版は電波なしでも開く', await game.title());
  await ctx.setOffline(false);

  const next = mkdtempSync(join(tmpdir(), 'hgp-new-'));
  cpSync(join(ROOT, 'photo-roguelike'), join(next, 'photo-roguelike'), { recursive: true });
  const page = changePage(NEW_PAGE);
  if ((changePage !== same && page === NEW_PAGE) || (changeSw && changeSw !== same && changeSw(NEW_SW) === NEW_SW)) throw new Error('差し替えを注入できなかった');
  writeFileSync(join(next, 'photo-roguelike/index.html'), page);
  if (changeSw) writeFileSync(join(next, 'photo-roguelike/sw.js'), changeSw(NEW_SW)); else dropSw = true;
  dir = next;
  await game.goto(`${BASE}/photo-roguelike/`);
  await until(async () => { const s = await state(other); return s.regs === 0 && !s.caches.some((k) => k.startsWith('house-gp-')); }, 12000);
  await game.waitForTimeout(500);
  const s = await state(other);
  ok((await game.innerText('body')).includes('公開を終了しました'), '開いた画面が告知になっている');
  ok(!s.caches.some((k) => k.startsWith('house-gp-')), '保存した一式が消えた', s.caches.join(', '));
  ok(s.regs === 0, 'Service Worker の登録が消えた', String(s.regs));
  ok(s.caches.includes('mawari-tower-test'), 'ほかのアプリの保存領域は残っている');
  ok(!s.caches.includes('transformers-cache'), '写真の鑑定に使ったモデルが消えた');
  ok(s.saved === '記録' && (await dbKeys(other)) > 0, '遊んだ記録は消していない');
  await ctx.setOffline(true);
  let title = '(開けない)';
  try { await game.goto(`${BASE}/photo-roguelike/`, { timeout: 8000 }); title = await game.title(); } catch { /* 開けないのが正しい */ }
  ok(title !== 'ハウス・グランプリ', '電波なしでも前の版は開かない', title);
  await ctx.close();
  rmSync(next, { recursive: true, force: true });
  return fails;
}

let bad = 0;
for (const [name, changeSw, changePage] of CASES) {
  console.log(name);
  const fails = await run(changeSw, changePage);
  if (!MUTATE) bad += fails.length;
  else if (!fails.length || fails.some((f) => f.startsWith('準備'))) { bad++; console.log('  NG: 変異を見つけられない'); }
}
await browser.close(); server.close();
rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `不合格 ${bad}` : '合格');
process.exit(bad ? 1 : 0);
