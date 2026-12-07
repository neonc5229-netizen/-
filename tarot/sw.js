// 离线缓存：第一次打开后，没有网络也能使用（深入解析和云同步除外）。
// 页面和脚本优先联网获取最新版本，断网时用缓存；牌面图片优先用缓存。

const CACHE = 'tarot-v3'

const CORE = [
  './',
  'index.html',
  'style.css',
  'cards.js',
  'meanings.js',
  'spreads.js',
  'interpret.js',
  'llm.js',
  'history.js',
  'sound.js',
  'sync.js',
  'share.js',
  'app.js',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
]

const pad = (n) => String(n).padStart(2, '0')
const IMAGES = [
  ...Array.from({ length: 22 }, (_, i) => `img/m${pad(i)}.webp`),
  ...['wands', 'cups', 'swords', 'pentacles'].flatMap((s) => Array.from({ length: 14 }, (_, i) => `img/${s}${pad(i + 1)}.webp`)),
]

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll([...CORE, ...IMAGES]))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tarot-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return

  if (url.pathname.includes('/img/')) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
            return res
          }),
      ),
    )
    return
  }

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy))
        }
        return res
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
  )
})
