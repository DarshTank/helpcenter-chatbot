/**
 * Help-centre health report -> output/help-centre-report.md
 *
 *   npm run report
 */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { buildInsights, insightsToMarkdown } from "../lib/insights";
import { isAdminConfigured } from "../lib/firebase/config";
import { getRepo } from "../lib/db";

const md = insightsToMarkdown(await buildInsights(isAdminConfigured() ? getRepo() : undefined));
fs.mkdirSync("output", { recursive: true });
fs.writeFileSync(path.join("output", "help-centre-report.md"), md);
console.log(md);
console.log("Wrote output/help-centre-report.md");
