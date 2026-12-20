/**
 * Deletes the subpages of תבנית:דרגה that the new version of the template no
 * longer uses, keeping /קבצים, /קישורים and /רשימת הדרגות.
 *
 * Dry run by default: it only lists what it would delete. Nothing is deleted
 * without --execute.
 *
 * Usage:
 *   node src/scripts/deleteDargaSubpages.js                 # dry run, prints the list
 *   node src/scripts/deleteDargaSubpages.js --execute       # really delete
 *
 * Options:
 *   --execute               Delete the pages (otherwise dry run).
 *   --reason "<text>"       Deletion reason (summary).
 *   --delay <ms>            Pause between deletions, default 1500.
 *   --limit <n>             Handle at most n candidates (useful for a first small batch).
 *   --include-talk          Also delete שיחת תבנית:דרגה/... pages (same exclusions).
 *   --include-used          Also delete subpages that are still transcluded somewhere.
 *                           By default such pages are skipped and listed in the report.
 *   --keep <name>           Extra subpage name to keep (repeatable).
 *   --keep-prefix <prefix>  Keep every subpage whose name starts with prefix (repeatable),
 *                           e.g. --keep-prefix "קישור/".
 *   --out <file>            Where to write the JSON report (default logs/deleteDargaSubpages_<time>.json).
 *
 * Login uses the usual WikiClient settings (MC_OAUTH_TOKEN, or MC_USER/MC_PASSWORD,
 * or hamichlol-bot.config.json). The account needs the delete right.
 */
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import { getRequestsInstance } from "../requests/requests.js";
import logger from "../logger.js";
import {
  TEMPLATE_NS,
  TEMPLATE_TALK_NS,
  BASE_NAME,
  DEFAULT_KEEP,
  selectCandidates,
  computeInUse,
  parseArgs,
} from "./dargaSubpagesLib.js";

const DEFAULT_REASON =
  "דף משנה של תבנית:דרגה שאינו בשימוש עוד לאחר עדכון התבנית";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const toArray = (v) => (v === undefined || v === true ? [] : [].concat(v));

async function listSubpages(req, namespace) {
  const result = await req.query({
    options: {
      list: "allpages",
      apnamespace: namespace,
      apprefix: BASE_NAME + "/",
      aplimit: "max",
    },
  });
  if (!Array.isArray(result)) {
    throw new Error(`Unexpected allpages result for namespace ${namespace}`);
  }
  return result.map(({ pageid, ns, title }) => ({ pageid, ns, title }));
}

async function getEmbedders(req, title) {
  const res = await req.query({
    options: { list: "embeddedin", eititle: title, eilimit: 50 },
    getContinue: false,
  });
  if (res?.error) throw new Error(`${res.error.code}: ${res.error.info}`);
  return {
    pages: res?.query?.embeddedin ?? [],
    more: !!res?.continue,
  };
}

export async function run(req, argv) {
  const args = parseArgs(argv);
  const execute = args.execute === true;
  const reason = typeof args.reason === "string" ? args.reason : DEFAULT_REASON;
  const delay = Number.parseInt(args.delay, 10) || 1500;
  const limit = Number.parseInt(args.limit, 10) || Infinity;
  const keep = [...DEFAULT_KEEP, ...toArray(args.keep)];
  const keepPrefixes = toArray(args["keep-prefix"]);
  const namespaces = args["include-talk"]
    ? [TEMPLATE_NS, TEMPLATE_TALK_NS]
    : [TEMPLATE_NS];

  logger.info(
    `${execute ? "EXECUTE" : "DRY RUN"}: keep=${JSON.stringify(keep)} keepPrefixes=${JSON.stringify(keepPrefixes)} namespaces=${namespaces.join(",")}`
  );

  let pages = [];
  for (const ns of namespaces) {
    pages = pages.concat(await listSubpages(req, ns));
  }
  const { candidates, kept } = selectCandidates(pages, { keep, keepPrefixes });
  logger.info(
    `Found ${pages.length} subpages: ${candidates.length} candidates, ${kept.length} kept (${kept.map((p) => p.title).join(" | ")})`
  );

  const report = {
    mode: execute ? "execute" : "dry-run",
    startedAt: new Date().toISOString(),
    reason,
    kept: kept.map((p) => p.title),
    toDelete: [],
    skippedInUse: [],
    deleted: [],
    failed: [],
  };

  const selected = candidates.slice(0, limit);

  // Phase 1: who transcludes each candidate (read-only).
  const usage = new Map();
  const truncated = new Set();
  for (const page of selected) {
    try {
      const { pages: embedders, more } = await getEmbedders(req, page.title);
      usage.set(page.title, embedders);
      if (more) truncated.add(page.title);
    } catch (error) {
      logger.error(`Could not check usage of ${page.title}`, error);
      report.failed.push({ title: page.title, error: String(error) });
    }
  }
  const inUse = args["include-used"] ? new Map() : computeInUse(usage);

  // Phase 2: delete (or, in a dry run, list) whatever is not in use.
  for (const page of selected) {
    if (!usage.has(page.title)) continue; // usage check failed, never delete blind
    if (inUse.has(page.title)) {
      const usedBy = inUse.get(page.title);
      report.skippedInUse.push({
        title: page.title,
        usedBy,
        more: truncated.has(page.title),
      });
      logger.info(
        `SKIP (in use) ${page.title} <- ${usedBy.slice(0, 3).join(", ")}${usedBy.length > 3 || truncated.has(page.title) ? " ..." : ""}`
      );
      continue;
    }
    report.toDelete.push(page.title);
    if (!execute) {
      logger.info(`WOULD DELETE ${page.title}`);
      continue;
    }
    try {
      const res = await req.delete(page.title, undefined, reason);
      if (res?.error) {
        throw new Error(`${res.error.code}: ${res.error.info}`);
      }
      report.deleted.push(page.title);
      logger.info(`DELETED ${page.title}`);
    } catch (error) {
      logger.error(`Failed to delete ${page.title}`, error);
      report.failed.push({ title: page.title, error: String(error) });
    }
    await sleep(delay);
  }

  report.finishedAt = new Date().toISOString();
  const out =
    typeof args.out === "string"
      ? args.out
      : path.join(
          process.env.LOG_DIR || "./logs",
          `deleteDargaSubpages_${report.startedAt.replace(/[:.]/g, "-")}.json`
        );
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  logger.info(
    `${report.mode}: ${execute ? report.deleted.length + " deleted" : report.toDelete.length + " would be deleted"}, ${report.skippedInUse.length} skipped (in use), ${report.failed.length} failed. Report: ${out}`
  );
  await req.logout();
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(getRequestsInstance(), process.argv.slice(2)).catch((error) => {
    logger.error(error);
    process.exitCode = 1;
  });
}
