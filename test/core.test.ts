import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze, parseEnv, looksSecret, publicPrefix } from "../src/core.js";

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "env-doctor-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

test("parseEnv handles comments, quotes and export", () => {
  const env = parseEnv("# comment\nFOO=bar\nexport BAZ=\"qux\"\nEMPTY=\nBAD LINE\nA=1 # trailing\n");
  assert.equal(env.get("FOO")?.value, "bar");
  assert.equal(env.get("BAZ")?.value, "qux");
  assert.equal(env.get("EMPTY")?.value, "");
  assert.equal(env.get("A")?.value, "1");
  assert.equal(env.has("BAD"), false);
});

test("clean project reports ok", () => {
  const dir = fixture({
    ".env": "API_URL=https://example.com\n",
    ".env.example": "API_URL=\n",
    ".gitignore": "node_modules\n.env\n",
    "src/index.ts": "fetch(process.env.API_URL);\n",
  });
  const report = analyze(dir);
  assert.equal(report.ok, true);
  assert.equal(report.issues.length, 0);
});

test("missing-from-env is an error", () => {
  const dir = fixture({
    ".env": "A=1\n",
    ".env.example": "A=\nB=\n",
    ".gitignore": ".env\n",
  });
  const report = analyze(dir);
  assert.equal(report.ok, false);
  assert.ok(report.issues.some((i) => i.code === "missing-from-env" && i.message.includes("B")));
});

test("public-prefixed secret is an error", () => {
  const dir = fixture({
    ".env": "NEXT_PUBLIC_API_SECRET=abc123\n",
    ".gitignore": ".env\n",
  });
  const report = analyze(dir);
  assert.ok(report.issues.some((i) => i.code === "public-secret"));
});

test("used but undefined variable is an error", () => {
  const dir = fixture({
    ".env": "A=1\n",
    ".gitignore": ".env\n",
    "src/app.ts": "const x = process.env.DATABASE_URL;\n",
  });
  const report = analyze(dir);
  assert.ok(report.issues.some((i) => i.code === "used-undefined" && i.message.includes("DATABASE_URL")));
});

test("env not gitignored is an error", () => {
  const dir = fixture({
    ".env": "A=1\n",
    ".gitignore": "node_modules\n",
  });
  const report = analyze(dir);
  assert.ok(report.issues.some((i) => i.code === "env-not-ignored"));
});

test("looksSecret and publicPrefix helpers", () => {
  assert.equal(looksSecret("STRIPE_SECRET_KEY"), true);
  assert.equal(looksSecret("API_URL"), false);
  assert.equal(publicPrefix("VITE_SOMETHING"), "VITE_");
  assert.equal(publicPrefix("PLAIN_NAME"), null);
});
