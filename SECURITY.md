# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| `v1.x` (latest release) | ✅ |
| Older tags / forks | ❌ — please upgrade |

## Reporting a vulnerability

GitHuBot stores encrypted webhook secrets and Discord credentials. Please **do not** open a public issue for security problems.

1. Prefer [GitHub Security Advisories](https://github.com/MatiDeZeta/GitHuBot/security/advisories/new) (private).
2. Include: affected version/commit, impact, and steps to reproduce (redact real secrets).
3. You should get an acknowledgement when practical; fixes are prioritized by severity.

## Trust boundaries

- **Webhook payload text is untrusted.** Anyone who can open an issue or PR on a tracked
  public repository can put text into a GitHuBot message. Titles, logins and bodies are
  escaped (markdown control characters, link syntax, leading headings, zero-width and
  bidi characters) and role pings are scoped with `allowedMentions`. Bodies still render
  ordinary formatting such as emphasis and code blocks — that is deliberate.
- **Whoever holds a webhook secret can sign any payload.** That is every server admin
  for their own repositories, so payload *values* are treated as hostile as well as
  payload text: a delivery body is not parsed until its signature has been verified,
  and filter patterns are never matched against a value longer than a real branch name
  or login could be.
- **Repository names belong to their server.** `/stats` shows instance-wide counters
  to anyone, but names a repository only to someone with Manage Server in the server
  that tracks it.
- **Logs hold ids and error messages, not message content.** The request that
  discord.js attaches to an API error — the whole rendered message — is removed before
  the error is logged.
- **`/metrics` is public unless `METRICS_TOKEN` is set.** It exposes delivery counters and
  uptime, not secrets or repository names.
- **Rate limiting depends on `TRUST_PROXY`.** In a proxied deployment without it, the
  per-IP limit degrades to a single shared bucket.
- **Replay protection is the delivery ledger, and it is bounded.** GitHub signs the body
  but no timestamp, so a replayed delivery is recognised only by its `X-GitHub-Delivery`
  id. Ids are kept for 30 days — ten times GitHub's own 3-day redelivery window — then
  pruned so the table cannot grow forever. A genuine delivery captured and replayed after
  that would post its (authentic, unaltered) message once more; it cannot be modified
  without the secret. A delivery that never reached Discord is released at once so
  GitHub's **Redeliver** can retry it.

## Dashboard

The optional web dashboard (`DASHBOARD_ENABLED`) is the only part of GitHuBot that
accepts browser traffic, so it is deliberately narrow:

- **Off by default.** With `DASHBOARD_ENABLED` unset, no `/dashboard` route is
  registered at all — not even a sign-in page.
- **Discord OAuth2 only**, scopes `identify guilds`. There is no password and no local
  account. A user sees only guilds where Discord itself reports `MANAGE_GUILD`, and
  every repo-scoped request re-checks that list; `DISCORD_ALLOWED_USER_ID`, when set,
  restricts sign-in to that one account.
- **It can change what `/repo` can change, and nothing more**: add and remove
  repositories, events, filters, channels, role mentions, appearance and server
  settings, plus reveal and rotate a webhook secret.
- **Every page and every change re-checks the permission live.** The server list in
  the session cookie is only a hint; on each request the bot asks Discord whether that
  user still holds `MANAGE_GUILD` in that server (the answer is reused for 60 seconds),
  so someone demoted or removed an hour ago cannot use a session that has not expired
  yet. The lookup bypasses discord.js's member cache: the bot runs without the
  `GuildMembers` intent, so a cached member never learns of a role change.
- **Channels and roles must belong to the server being edited.** An id from another
  server is refused, so the dashboard cannot be used to post into a server the user
  does not manage.
- **Channels the signed-in member cannot see are neither listed, named nor accepted.**
  Manage Server does not grant access to private channels, so the dashboard does not
  either: a repository that posts to one shows "a private channel".
- **Cross-site POSTs are refused before the form token is looked at**, using the
  browser's `Sec-Fetch-Site` header, or `Origin` where that is absent.
- **Secrets are returned only in answer to a POST** carrying the session's form token
  — on add, reveal and rotate — and never appear in a `GET` page, so they cannot end
  up in a link, the history or a reload.
- **Sign-out is a POST with the form token**, so another site cannot sign a user out.
- **Sessions are signed cookies**: an HMAC over a JSON payload, keyed by a value
  derived from `MASTER_KEY` rather than `MASTER_KEY` itself, so a signing flaw cannot
  become a decryption oracle. Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure`
  whenever the base URL is https.
- **Signing out ends the session on the server.** Each session carries an id; sign-out
  records it as ended until it would have expired, and "sign out everywhere" ends every
  session that user started before the click. A copied cookie therefore stops working
  when its owner signs out, not hours later. Cookies issued before 1.5.0 carry no id
  and are no longer accepted.
- **Changes are recorded.** Every change made in the dashboard or with `/repo` is
  written to a per-server history: who, what, which repository, when. It never holds a
  secret or a setting's contents.
- **A server can track at most `MAX_REPOS_PER_SERVER` repositories** (100 by default),
  so one server's admin cannot grow the database without bound.
- **CSRF is checked on every action** with a per-session token compared in constant
  time, and the OAuth `state` parameter is checked the same way to prevent login CSRF.
- **Sign-in uses PKCE (S256)**, so an authorization code that leaks from the redirect
  cannot be exchanged by anyone else. The verifier is derived from the `state` with a key
  from `MASTER_KEY` and never leaves the server. The `iss` parameter Discord adds to the
  redirect must name Discord when it is present (RFC 9207).
- **All rendered values are HTML-escaped**, including `lastError`, which can carry
  attacker-influenced repository text.
- **Nothing inline is allowed.** The pages load one script and one stylesheet, both
  from the bot's own origin, and carry no inline script, handler or `style` attribute,
  so they are served under `default-src 'none'; script-src 'self'; style-src 'self'` —
  an escaping mistake could not execute or restyle anything even if one slipped
  through. `require-trusted-types-for 'script'` with `trusted-types 'none'` closes the
  same door for the page's own script: the browser refuses to let it turn a string into
  markup, and it never tries to. Avatars from `cdn.discordapp.com` are the only cross-origin load.
  Alongside it: `frame-ancestors 'none'` and `X-Frame-Options: DENY`
  (clickjacking), `form-action 'self'`, `base-uri 'none'`, `nosniff`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Opener/Resource-Policy: same-origin`,
  and HSTS on https.
- **`Cache-Control: no-store`** on every dashboard response, so per-user data is never
  held by a proxy or returned by the back button after sign-out.
- **Cookies use the `__Host-` prefix over https**, which browsers only accept on a
  Secure, `Path=/`, domain-less cookie — a compromised sibling subdomain cannot
  overwrite the session.
- **The routes are an encapsulated Fastify plugin**, so the form-body parser and these
  headers apply to the dashboard only; the webhook endpoint still refuses anything but
  JSON (verified by test).
- **`/dashboard/login` and the OAuth callback are rate-limited** to 10/min, well under
  the global allowance, since both are unauthenticated and each costs a Discord call.

## Supply chain

A bot that holds a Discord token and decrypts webhook secrets is a worthwhile target, and
the realistic path in is a dependency rather than this code. The controls below are all
enforced in CI, so they fail a pull request rather than relying on anyone remembering.

| Control | Where | What it stops |
| --- | --- | --- |
| `minimumReleaseAge: 4320` (72h) | `pnpm-workspace.yaml` | A version published in the last 72 hours cannot be installed — including one already written into the lockfile. Compromised releases are typically yanked within hours, so this skips the exposure window entirely. |
| `allowBuilds` allow-list | `pnpm-workspace.yaml` | Install-time lifecycle scripts are the main malware execution path. pnpm blocks them by default; only `better-sqlite3` and `esbuild` may run, both because they link a native binary. CI fails if that list changes. |
| Committed `pnpm-lock.yaml` + `--frozen-lockfile` | CI, `docker/Dockerfile` | No dependency can enter the tree without a reviewed lockfile diff. |
| `pnpm audit --audit-level moderate` | CI | Fails the build on known advisories. |
| `pnpm store status` | CI | Recomputes every package's hash and reports files mutated after extraction. |
| Actions pinned by commit SHA | `.github/workflows/ci.yml` | A tag like `@v4` is mutable and can be repointed at malicious code; a SHA cannot. |
| Base image pinned by digest | `docker/Dockerfile` | A rebuild cannot silently pull a different `node:24-alpine`. |
| Dependabot (npm, actions, docker) | `.github/dependabot.yml` | Updates arrive as reviewable PRs, and the SHA/digest pins stay current instead of rotting. A 3-day `cooldown` keeps it from proposing a release younger than the install policy allows. |

Run the same checks locally with `pnpm audit:supply-chain`.

**What Dependabot is and is not.** It bumps version numbers and raises PRs; it does
not inspect package contents, so it is a delivery mechanism, not a malware check.
The controls that actually gate what enters the tree are the release-age cooldown,
the build allow-list, the frozen lockfile, the store-integrity check and `pnpm audit`
— all enforced in CI, where a Dependabot PR has to pass like any other change.
Security updates intentionally bypass the cooldown so CVE fixes are not delayed.

**Expected finding:** `pnpm store status` always reports `esbuild` as modified. That is
esbuild's own `postinstall` replacing its JS shim with the platform binary — the result is
byte-identical to the binary in `@esbuild/linux-x64`, whose hash pnpm verifies. Any *other*
package reported as modified is not expected and should be investigated.

**Emergency override.** For a same-day security patch you have actually read, bypass the
cooldown per command rather than lowering it permanently:

```bash
pnpm add <pkg>@<version> --config.minimumReleaseAge=0
```

## Privacy

What GitHuBot stores, for how long, and how it is deleted is documented in
[PRIVACY.md](PRIVACY.md).

## Out of scope (by design)

- Asking the bot to hold a `GITHUB_TOKEN` or call the GitHub API — that is intentionally unsupported.
- Compromised Discord bot tokens or leaked `MASTER_KEY` / webhook secrets from operator misconfiguration — rotate those credentials immediately.
