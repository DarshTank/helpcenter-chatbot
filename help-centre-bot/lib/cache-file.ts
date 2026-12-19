/** On-disk answer cache for the command-line scripts (the web app uses Firestore). */
import fs from "node:fs";
import path from "node:path";
import type { AnswerCache, BotAnswer } from "./bot";

export function fileCache(dir: string): AnswerCache {
  return {
    async get(key) {
      const file = path.join(dir, `${key}.json`);
      return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as BotAnswer) : null;
    },
    async set(key, answer) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify(answer, null, 2));
    },
  };
}
