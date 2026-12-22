const SITE = "https://fitnessprogramer.com";
const SITEMAP_COUNT = 7;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = "fit-circle personal app (exercise GIF lookup)";

export const GIF_HOST = "fitnessprogramer.com";
export const GIF_PATH_PREFIX = "/wp-content/uploads/";

function titleCase(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Parse one exercise sitemap into { slug, name, gifUrl } entries. */
export function parseExerciseSitemap(xml) {
  const entries = [];
  for (const block of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const body = block[1];
    const slug = body.match(
      /<loc>https:\/\/fitnessprogramer\.com\/exercise\/([^/<]+)\/<\/loc>/,
    )?.[1];
    const gifUrl = [...body.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)]
      .map((m) => m[1].trim())
      .find((url) => url.toLowerCase().endsWith(".gif"));
    if (slug && gifUrl) {
      entries.push({ slug, name: titleCase(slug), gifUrl });
    }
  }
  return entries;
}

async function loadIndex() {
  // The sitemap is the allowed way to list exercises: the site's own search
  // pages are disallowed in robots.txt, so we search this list locally.
  const maps = await Promise.all(
    Array.from({ length: SITEMAP_COUNT }, async (_, i) => {
      const res = await fetch(`${SITE}/winner_exercise-sitemap${i + 1}.xml`, {
        headers: { "User-Agent": USER_AGENT },
      });
      if (!res.ok) throw new Error(`Sitemap ${i + 1} returned ${res.status}`);
      return parseExerciseSitemap(await res.text());
    }),
  );

  const seen = new Set();
  const entries = [];
  for (const entry of maps.flat()) {
    if (seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    entries.push(entry);
  }
  return entries;
}

const cache = (globalThis.__fpIndexCache ??= { at: 0, entries: null, pending: null });

/** Exercise list from the site's sitemaps, cached in memory for 24 hours. */
export async function getExerciseIndex() {
  if (cache.entries && Date.now() - cache.at < CACHE_TTL_MS) return cache.entries;
  if (!cache.pending) {
    cache.pending = loadIndex()
      .then((entries) => {
        cache.entries = entries;
        cache.at = Date.now();
        return entries;
      })
      .finally(() => {
        cache.pending = null;
      });
  }
  return cache.pending;
}

/** Every word in the query must appear in the exercise name. */
export function searchIndex(entries, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return entries.filter((entry) => {
    const haystack = entry.name.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** File name to save under, taken from the GIF URL (letters, digits, . _ - only). */
export function gifFileName(gifUrl) {
  const name = decodeURIComponent(new URL(gifUrl).pathname.split("/").pop() ?? "");
  return /^[A-Za-z0-9._-]+\.gif$/i.test(name) ? name : null;
}
