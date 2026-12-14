import type { GraphFile, ImageReviews } from "../types";

const LS_KEY = "sztargraf.imageReviews";

export const reviewsUrl = () => `${import.meta.env.BASE_URL}data/image_reviews.json`;

/** Reviews committed in the repo (public/data/image_reviews.json). Missing file = no reviews. */
export async function fetchSavedReviews(): Promise<ImageReviews> {
  try {
    const r = await fetch(reviewsUrl(), { cache: "no-store" });
    if (!r.ok) return {};
    const j = await r.json();
    return j && typeof j === "object" ? (j as ImageReviews) : {};
  } catch {
    return {};
  }
}

/** Local, not-yet-exported edits made in the debug page (take priority over the saved file). */
export function loadLocalReviews(): ImageReviews | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as ImageReviews) : null;
  } catch {
    return null;
  }
}

export function saveLocalReviews(r: ImageReviews) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(r));
  } catch {
    /* storage full / disabled: ignore */
  }
}

/** Rejected photos become initials; approved/adjusted ones get their crop focus. */
export function applyReviews(data: GraphFile, reviews: ImageReviews): GraphFile {
  if (Object.keys(reviews).length === 0) return data;
  return {
    ...data,
    nodes: data.nodes.map((n) => {
      const rv = reviews[n.id];
      if (!rv) return n;
      if (rv.status === "rejected") return { ...n, imageUrl: undefined };
      if (rv.x !== undefined || rv.y !== undefined) return { ...n, imageFocus: { x: rv.x ?? 0.5, y: rv.y ?? 0.12 } };
      return n;
    }),
  };
}

/** Persist to disk when running the dev server (see vite.config.ts); resolves false in production. */
export async function saveToDisk(reviews: ImageReviews): Promise<boolean> {
  try {
    const r = await fetch("/__api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reviews, null, 1),
    });
    return r.ok;
  } catch {
    return false;
  }
}
