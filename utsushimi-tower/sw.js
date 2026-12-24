// このページは公開を停止した(2026-12-24)。このファイルは消さない。
//
// 前に開いた端末には、オフラインで遊べるように古いアプリ一式が保存されている。
// 次に開いた時にこのファイルが古い Service Worker と入れ替わり、保存した一式を消して、自分の登録も解除する。
// 同じサイトにほかのアプリもあるので、消すのは自分の名前(mawari-tower-)の保存領域だけ。
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((k) => k.startsWith('mawari-tower-')).map((k) => caches.delete(k)));
    await self.registration.unregister();
  })());
});
