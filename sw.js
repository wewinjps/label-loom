/* Label Loom — 홈 화면 설치형 서비스워커 (2026-12-15a)
   · 화면·파일 모두 네트워크 우선: 고쳐 올리면 다음에 열 때 바로 반영된다. 끊겼을 때만 캐시로 연다.
   · 같은 출처(wewinjps.github.io)에 앱이 여러 개 살아 있다 — 다른 앱의 캐시는 절대 지우지 않는다(label-loom-* 만).
   · 페이지가 「업데이트 받기」로 SKIP_WAITING 을 보내면 대기 없이 바로 새 버전으로 활성화한다. */
const CACHE = "label-loom-shell-20261216p";
const PREFIX = "label-loom-";
const CORE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./pwa-update.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(CORE.map((u) => c.add(new Request(u, { cache: "reload" })))))
      .then(() => self.skipWaiting())
  );
});

/* 🔄 새 버전 즉시 반영 — 「업데이트 받기」가 보내는 신호 */
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf(PREFIX) === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;   // 바깥 사이트·API 는 그대로 통과

  e.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req).then((hit) => {
      if (hit) return hit;
      if (req.mode === "navigate") return caches.match("./index.html");
      return Response.error();
    }))
  );
});
