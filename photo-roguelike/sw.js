// このページは公開を終了した(2026-12-31)。このファイルは消さない。
//
// 前に開いた端末には、オフラインで遊べるように古いアプリ一式が保存されている。
// 次に開いた時にこのファイルが古い Service Worker と入れ替わり、保存した一式を消して、自分の登録も解除する。
// 同じサイトにほかのアプリもあるので、消すのは自分の名前(house-gp-)の保存領域と、
// 写真の鑑定に使ったモデルの保存領域(transformers-cache。このサイトで使うアプリはもう無い)だけ。遊んだ記録には触らない。
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((k) => k.startsWith('house-gp-') || k === 'transformers-cache').map((k) => caches.delete(k)));
    await self.registration.unregister();
  })());
});
