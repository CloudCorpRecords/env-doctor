import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export interface EnvEntry {
  value: string;
  line: number;
}

export interface Issue {
  level: "error" | "warn";
  code: string;
  message: string;
  file?: string;
  line?: number;
}

export interface Report {
  dir: string;
  envFile: string | null;
  exampleFile: string | null;
  defined: string[];
  issues: Issue[];
  ok: boolean;
}

export const PUBLIC_PREFIXES = ["NEXT_PUBLIC_", "VITE_", "PUBLIC_", "EXPO_PUBLIC_", "GATSBY_", "REACT_APP_"];
const SECRET_WORDS = ["SECRET", "TOKEN", "PASSWORD", "PASSWD", "PRIVATE", "API_KEY", "APIKEY", "AUTH", "CREDENTIAL"];
const CODE_EXTS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts", ".vue", ".svelte"]);
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".next", "build", "coverage", ".turbo"]);

/** Parse a dotenv file into name -> {value, line}. Handles comments, quotes and `export` prefixes. */
export function parseEnv(text: string): Map<string, EnvEntry> {
  const out = new Map<string, EnvEntry>();
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hash = value.indexOf(" #");
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    out.set(name, { value, line: i + 1 });
  }
  return out;
}

function* walk(dir: string): Generator<string> {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) yield* walk(full);
    else if (st.isFile()) yield full;
  }
}

function extOf(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? path.slice(dot) : "";
}

/** Find every environment variable referenced from source code in the tree. */
export function scanCodeUsage(root: string): Map<string, { file: string; line: number }[]> {
  const usage = new Map<string, { file: string; line: number }[]>();
  const patterns = [
    /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    /process\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g,
    /import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    /Deno\.env\.get\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\)/g,
  ];
  for (const file of walk(root)) {
    if (!CODE_EXTS.has(extOf(file))) continue;
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let li = 0; li < lines.length; li++) {
      for (const re of patterns) {
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(lines[li])) !== null) {
          const name = m[1];
          if (!usage.has(name)) usage.set(name, []);
          usage.get(name)!.push({ file: relative(root, file), line: li + 1 });
        }
      }
    }
  }
  return usage;
}

export function looksSecret(name: string): boolean {
  const upper = name.toUpperCase();
  return SECRET_WORDS.some((w) => upper.includes(w));
}

export function publicPrefix(name: string): string | null {
  for (const p of PUBLIC_PREFIXES) if (name.startsWith(p)) return p;
  return null;
}

/** Run the full audit over a project directory. */
export function analyze(root: string): Report {
  const issues: Issue[] = [];
  const envPath = join(root, ".env");
  const examplePath = [".env.example", ".env.sample", ".env.template"]
    .map((n) => join(root, n))
    .find((p) => existsSync(p));

  const env = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : new Map<string, EnvEntry>();
  const example = examplePath ? parseEnv(readFileSync(examplePath, "utf8")) : new Map<string, EnvEntry>();
  const usage = scanCodeUsage(root);

  if (!existsSync(envPath) && !examplePath && usage.size === 0) {
    issues.push({ level: "warn", code: "no-env-files", message: "No .env, no .env.example and no env usage found in code. Nothing to audit." });
  }

  // .env present but not gitignored: leak risk.
  if (existsSync(envPath)) {
    const giPath = join(root, ".gitignore");
    const gi = existsSync(giPath) ? readFileSync(giPath, "utf8") : "";
    const ignored = gi.split(/\r?\n/).some((l) => {
      const t = l.trim();
      return t === ".env" || t === ".env*" || t === "*.env" || t === ".env.local" || t.startsWith(".env");
    });
    if (!ignored) {
      issues.push({ level: "error", code: "env-not-ignored", message: ".env exists but .gitignore does not ignore it. One `git add .` leaks every secret.", file: ".env" });
    }
  }

  // In the example but missing from .env: the app will run with an undefined var.
  for (const [name, entry] of example) {
    if (!env.has(name)) {
      issues.push({ level: "error", code: "missing-from-env", message: `${name} is documented in the example file but missing from .env.`, file: examplePath ? relative(root, examplePath) : undefined, line: entry.line });
    }
  }
  // In .env but not documented in the example (only when an example exists).
  if (examplePath) {
    for (const [name, entry] of env) {
      if (!example.has(name)) {
        issues.push({ level: "warn", code: "undocumented", message: `${name} is set in .env but not documented in the example file. New teammates will not know it exists.`, file: ".env", line: entry.line });
      }
    }
  }
  // Empty values in .env.
  for (const [name, entry] of env) {
    if (entry.value === "") {
      issues.push({ level: "warn", code: "empty-value", message: `${name} is set but empty in .env.`, file: ".env", line: entry.line });
    }
  }
  // Public-prefixed names that look like secrets ship to the browser bundle.
  for (const name of new Set([...env.keys(), ...example.keys(), ...usage.keys()])) {
    const prefix = publicPrefix(name);
    if (prefix && looksSecret(name)) {
      issues.push({ level: "error", code: "public-secret", message: `${name} starts with ${prefix}, so it is inlined into the client bundle, but its name looks like a secret. Rename it without the public prefix and treat the current value as leaked.`, file: env.has(name) ? ".env" : undefined, line: env.get(name)?.line });
    }
  }
  // Used in code but defined nowhere.
  for (const [name, sites] of usage) {
    if (!env.has(name) && !example.has(name)) {
      issues.push({ level: "error", code: "used-undefined", message: `${name} is read in code (${sites[0].file}:${sites[0].line}${sites.length > 1 ? ` and ${sites.length - 1} more place(s)` : ""}) but is not defined in .env or the example file.`, file: sites[0].file, line: sites[0].line });
    }
  }
  // Defined but never read in code (only when code was actually scanned).
  if (usage.size > 0) {
    for (const [name, entry] of env) {
      if (!usage.has(name) && !example.has(name)) {
        issues.push({ level: "warn", code: "defined-unused", message: `${name} is defined in .env but never read in the scanned code. It may be dead config, or used by a tool outside the scan.`, file: ".env", line: entry.line });
      }
    }
  }

  const defined = [...new Set([...env.keys(), ...example.keys()])].sort();
  return {
    dir: root,
    envFile: existsSync(envPath) ? ".env" : null,
    exampleFile: examplePath ? relative(root, examplePath) : null,
    defined,
    issues,
    ok: !issues.some((i) => i.level === "error"),
  };
}

export function formatReport(report: Report): string {
  const lines: string[] = [];
  lines.push(`env-doctor: ${report.dir}`);
  lines.push(`  .env: ${report.envFile ?? "not found"}   example: ${report.exampleFile ?? "not found"}   variables known: ${report.defined.length}`);
  if (report.issues.length === 0) {
    lines.push("  OK: no problems found.");
    return lines.join("\n");
  }
  for (const issue of report.issues) {
    const where = issue.file ? ` (${issue.file}${issue.line ? `:${issue.line}` : ""})` : "";
    lines.push(`  ${issue.level === "error" ? "ERROR" : "warn "} [${issue.code}] ${issue.message}${where}`);
  }
  const errors = report.issues.filter((i) => i.level === "error").length;
  lines.push(`  ${errors} error(s), ${report.issues.length - errors} warning(s).`);
  return lines.join("\n");
}
