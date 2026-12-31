/**
 * Throttled image loader for Wikimedia Commons thumbnails.
 *
 * Loading 150–1000 Commons URLs simultaneously triggers HTTP 429 rate limits, which previously
 * got cached permanently as "failed". This queue caps concurrency to 6, prioritizes focused/visible
 * nodes, retries transient errors with backoff, and notifies canvas subscribers in smooth batches.
 */

interface Entry {
  img?: HTMLImageElement;
  status: "queued" | "loading" | "loaded" | "cooldown";
  retries: number;
  retryAt: number;
}

const MAX_CONCURRENT = 6;
const MAX_RETRIES = 3;
const RETRY_DELAYS_MS = [1500, 4500, 12000];
const COOLDOWN_MS = 25000;

const cache = new Map<string, Entry>();
const queue: string[] = [];
const queuedSet = new Set<string>();
let active = 0;

const listeners = new Set<() => void>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

function notifySoon() {
  if (notifyTimer !== null) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    for (const fn of listeners) fn();
  }, 120);
}

export function subscribeImageLoads(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Drop pending background downloads when switching views so newly visible stars load first. */
export function clearPendingQueue() {
  for (const url of queue) {
    const e = cache.get(url);
    if (e && e.status === "queued") cache.delete(url);
  }
  queue.length = 0;
  queuedSet.clear();
}

function pump() {
  while (active < MAX_CONCURRENT && queue.length > 0) {
    const url = queue.shift()!;
    queuedSet.delete(url);
    const entry = cache.get(url);
    if (!entry || entry.status !== "queued") continue;

    entry.status = "loading";
    active++;

    const img = new Image();
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";

    img.onload = () => {
      active--;
      entry.img = img;
      entry.status = "loaded";
      notifySoon();
      pump();
    };

    img.onerror = () => {
      active--;
      if (entry.retries < MAX_RETRIES) {
        const delay = RETRY_DELAYS_MS[entry.retries] ?? 10000;
        entry.retries++;
        entry.status = "cooldown";
        entry.retryAt = Date.now() + delay;
        setTimeout(() => {
          const cur = cache.get(url);
          if (cur && cur.status === "cooldown") {
            cur.status = "queued";
            if (!queuedSet.has(url)) {
              queue.push(url);
              queuedSet.add(url);
            }
            pump();
          }
        }, delay);
      } else {
        // Never lock out permanently — allow retry later if the user visits this person again.
        entry.status = "cooldown";
        entry.retryAt = Date.now() + COOLDOWN_MS;
      }
      pump();
    };

    img.src = url;
  }
}

/** Returns the loaded HTMLImageElement if ready, otherwise enqueues it cleanly. */
export function requestImage(url: string | undefined, priority = false): HTMLImageElement | null {
  if (!url) return null;
  const hit = cache.get(url);
  if (hit) {
    if (hit.status === "loaded" && hit.img) return hit.img;
    if (hit.status === "queued" && priority) {
      const idx = queue.indexOf(url);
      if (idx > 0) {
        queue.splice(idx, 1);
        queue.unshift(url);
      }
      return null;
    }
    if (hit.status === "cooldown" && Date.now() >= hit.retryAt) {
      hit.status = "queued";
      hit.retries = 0;
      if (!queuedSet.has(url)) {
        if (priority) queue.unshift(url);
        else queue.push(url);
        queuedSet.add(url);
      }
      pump();
    }
    return null;
  }

  cache.set(url, { status: "queued", retries: 0, retryAt: 0 });
  if (priority) queue.unshift(url);
  else queue.push(url);
  queuedSet.add(url);
  pump();
  return null;
}
