import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export interface Article {
  id: string;
  title: string;
  updated: string; // YYYY-MM-DD
  body: string;
  /** Set when a newer article on the same topic replaces this one. */
  supersededBy?: string;
  supersededReason?: string;
}

export interface Corpus {
  all: Article[];
  /** Articles the bot may use and cite (everything that is not out of date). */
  active: Article[];
  byId: Map<string, Article>;
  /** Hash of the active corpus; changes whenever an article changes. Used for caching. */
  version: string;
}

export const DATA_DIR = path.join(process.cwd(), "data");

export function parseArticle(markdown: string, fileName = "?"): Article {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const title = lines[0]?.replace(/^#\s*/, "").trim();
  const idLine = lines.find((l) => /^Article:\s*/i.test(l));
  const dateLine = lines.find((l) => /^Last updated:\s*/i.test(l));
  if (!title || !idLine || !dateLine) {
    throw new Error(`Article ${fileName} is missing a title, "Article:" or "Last updated:" line`);
  }
  const id = idLine.replace(/^Article:\s*/i, "").trim();
  const updated = dateLine.replace(/^Last updated:\s*/i, "").trim();
  const headerEnd = lines.indexOf(dateLine);
  const body = lines.slice(headerEnd + 1).join("\n").trim();
  return { id, title, updated, body };
}

interface ConflictFile {
  superseded: { id: string; supersededBy: string; reason: string }[];
}

let cached: Corpus | null = null;

export function loadCorpus(dataDir = DATA_DIR): Corpus {
  if (cached && dataDir === DATA_DIR) return cached;

  const dir = path.join(dataDir, "articles");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  const all = files.map((f) => parseArticle(fs.readFileSync(path.join(dir, f), "utf8"), f));
  const byId = new Map(all.map((a) => [a.id, a]));

  const conflictPath = path.join(dataDir, "article-conflicts.json");
  if (fs.existsSync(conflictPath)) {
    const conflicts = JSON.parse(fs.readFileSync(conflictPath, "utf8")) as ConflictFile;
    for (const c of conflicts.superseded) {
      const old = byId.get(c.id);
      const newer = byId.get(c.supersededBy);
      if (!old || !newer) throw new Error(`article-conflicts.json names unknown article ${c.id} or ${c.supersededBy}`);
      if (old.updated >= newer.updated) {
        throw new Error(`${c.id} is marked out of date but is not older than ${c.supersededBy}`);
      }
      old.supersededBy = c.supersededBy;
      old.supersededReason = c.reason;
    }
  }

  const active = all.filter((a) => !a.supersededBy);
  const version = crypto
    .createHash("sha256")
    .update(active.map((a) => `${a.id}|${a.updated}|${a.title}|${a.body}`).join("\n"))
    .digest("hex")
    .slice(0, 12);

  const corpus = { all, active, byId, version };
  if (dataDir === DATA_DIR) cached = corpus;
  return corpus;
}
