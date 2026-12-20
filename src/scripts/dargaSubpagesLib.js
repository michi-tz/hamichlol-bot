/**
 * Pure helpers for deleteDargaSubpages.js (no network access), kept apart so
 * they can be unit-tested without logging in to the wiki.
 */

export const TEMPLATE_NS = 10;
export const TEMPLATE_TALK_NS = 11;
export const BASE_NAME = "דרגה";

/** Subpages of תבנית:דרגה that the new version of the template still uses. */
export const DEFAULT_KEEP = ["קבצים", "קישורים", "רשימת הדרגות"];

/**
 * Returns the part of a title after "<namespace>:דרגה/", or null when the
 * title is not a subpage of the template.
 * @param {string} title
 * @returns {string|null}
 */
export function subpageName(title) {
  const colon = title.indexOf(":");
  const rest = colon === -1 ? title : title.slice(colon + 1);
  const prefix = BASE_NAME + "/";
  return rest.startsWith(prefix) ? rest.slice(prefix.length) : null;
}

/**
 * Whether a subpage must be kept: it is one of the kept names, a subpage of
 * a kept name, or starts with one of the kept prefixes.
 * @param {string} title
 * @param {{keep?: string[], keepPrefixes?: string[]}} [options]
 * @returns {boolean}
 */
export function isKept(title, { keep = DEFAULT_KEEP, keepPrefixes = [] } = {}) {
  const name = subpageName(title);
  if (name === null) return true; // never touch anything that isn't a subpage
  if (keep.some((k) => name === k || name.startsWith(k + "/"))) return true;
  return keepPrefixes.some((p) => name.startsWith(p));
}

/**
 * Splits a page list into pages to delete and pages kept.
 * @param {Array<{title: string}>} pages
 * @param {{keep?: string[], keepPrefixes?: string[]}} [options]
 * @returns {{candidates: Array<{title: string}>, kept: Array<{title: string}>}}
 */
export function selectCandidates(pages, options) {
  const candidates = [];
  const kept = [];
  for (const page of pages) {
    (isKept(page.title, options) ? kept : candidates).push(page);
  }
  return { candidates, kept };
}

/**
 * Filters the pages that transclude a subpage down to the ones that matter:
 * transclusions from other subpages that are themselves about to be deleted
 * don't count, but kept subpages (e.g. רשימת הדרגות) and articles do.
 * @param {Array<{title: string}>} embedders
 * @param {Set<string>} candidateTitles
 * @returns {Array<{title: string}>}
 */
export function relevantEmbedders(embedders, candidateTitles) {
  return embedders.filter((e) => !candidateTitles.has(e.title));
}

/**
 * Minimal CLI parser: --flag, --key value, --key=value. Repeated keys collect
 * into an array.
 * @param {string[]} argv
 * @returns {Object}
 */
export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    let key = arg.slice(2);
    let value = true;
    const eq = key.indexOf("=");
    if (eq !== -1) {
      value = key.slice(eq + 1);
      key = key.slice(0, eq);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      value = argv[++i];
    }
    if (key in args) {
      args[key] = [].concat(args[key], value);
    } else {
      args[key] = value;
    }
  }
  return args;
}

/**
 * Decides which candidates are still in use. A candidate is in use when a page
 * that will stay (an article, a kept subpage, any non-candidate) transcludes
 * it, or when another candidate that is itself in use transcludes it, so a
 * page that stays never loses a subpage it still needs.
 * @param {Map<string, Array<{title: string}>>} usage - candidate title -> its embedders
 * @returns {Map<string, string[]>} in-use candidate title -> the embedders that keep it
 */
export function computeInUse(usage) {
  const candidateTitles = new Set(usage.keys());
  const inUse = new Map();
  for (const [title, embedders] of usage) {
    const outside = relevantEmbedders(embedders, candidateTitles);
    if (outside.length > 0) inUse.set(title, outside.map((e) => e.title));
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [title, embedders] of usage) {
      if (inUse.has(title)) continue;
      const via = embedders.filter((e) => inUse.has(e.title));
      if (via.length > 0) {
        inUse.set(title, via.map((e) => e.title));
        changed = true;
      }
    }
  }
  return inUse;
}
