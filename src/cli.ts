#!/usr/bin/env node
import { resolve } from "node:path";
import { analyze, formatReport } from "./core.js";

const VERSION = "1.0.0";

function usage(): string {
  return [
    `env-doctor ${VERSION}`,
    "",
    "Audit a project's environment variables: .env vs .env.example vs the code that reads them.",
    "",
    "Usage:",
    "  env-doctor [dir] [--json] [--strict]",
    "",
    "Options:",
    "  --json     Print the full report as JSON (for agents and CI).",
    "  --strict   Exit 1 on warnings too, not just errors.",
    "  --version  Print the version.",
    "  --help     Print this help.",
    "",
    "Exit codes: 0 = clean, 1 = problems found, 2 = usage error.",
  ].join("\n");
}

function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.includes("--version") || args.includes("-v")) {
    console.log(VERSION);
    return 0;
  }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(usage());
    return 0;
  }
  const json = args.includes("--json");
  const strict = args.includes("--strict");
  const positional = args.filter((a) => !a.startsWith("-"));
  if (positional.length > 1) {
    console.error(usage());
    return 2;
  }
  const dir = resolve(positional[0] ?? ".");
  const report = analyze(dir);
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatReport(report));
  }
  if (!report.ok) return 1;
  if (strict && report.issues.length > 0) return 1;
  return 0;
}

process.exit(main(process.argv));
