# env-doctor

**Your `.env` is lying to you.** env-doctor audits a project's environment variables three ways at once: `.env` against `.env.example`, both against the code that actually reads them, and public-prefixed names against the secrets they leak into your client bundle.

Zero dependencies. One command. Works in any JavaScript or TypeScript repo, and plays well with Claude Code, Cursor, Codex and CI.

```bash
npx -y @reneturcios/env-doctor
```

## What it catches

- **Missing variables** — documented in `.env.example`, absent from `.env`. Your app starts, then fails somewhere weird.
- **Used but undefined** — code reads `process.env.DATABASE_URL` and no env file defines it anywhere.
- **Public secrets** — `NEXT_PUBLIC_...`, `VITE_...` and friends are inlined into the browser bundle. If the name looks like a secret (`SECRET`, `TOKEN`, `API_KEY`, `PASSWORD`...), env-doctor flags it as an error and tells you to treat the value as leaked.
- **`.env` not gitignored** — the one `git add .` that leaks everything.
- **Empty values, undocumented variables, dead config** — warnings that keep the files honest.

## Quickstart

```bash
# audit the current directory
npx -y @reneturcios/env-doctor

# audit another project, machine-readable output for agents and CI
npx -y @reneturcios/env-doctor ./my-app --json

# fail on warnings too
npx -y @reneturcios/env-doctor --strict
```

Example output:

```
env-doctor: /home/you/my-app
  .env: .env   example: .env.example   variables known: 14
  ERROR [public-secret] NEXT_PUBLIC_STRIPE_SECRET starts with NEXT_PUBLIC_, so it is inlined into the client bundle, but its name looks like a secret. (.env:3)
  ERROR [used-undefined] SENTRY_DSN is read in code (src/main.ts:12) but is not defined in .env or the example file.
  warn  [empty-value] CACHE_TTL is set but empty in .env. (.env:9)
  2 error(s), 1 warning(s).
```

Exit codes: `0` clean, `1` problems found, `2` usage error. `--json` prints the full structured report (every issue carries a stable `code`, `level`, `file` and `line`) so an agent or a CI step can act on it directly.

## Why not gitleaks?

gitleaks scans history for secret-shaped strings. env-doctor answers a different question: is your env *configuration* coherent — do the files, the docs and the code agree, and is anything public that should not be? Run both; they catch different bugs.

## Part of a suite

- [mcp-token-audit](https://www.npmjs.com/package/@reneturcios/mcp-token-audit) — audit the context-token cost of your MCP server tools.
- [agent-rules-lint](https://www.npmjs.com/package/@reneturcios/agent-rules-lint) — lint AGENTS.md / CLAUDE.md / .cursorrules for stale paths and bloat.
- [llms-txt-gen](https://www.npmjs.com/package/@reneturcios/llms-txt-gen) — generate llms.txt and AGENTS.md from your README.

## License

MIT © Rene Turcios
