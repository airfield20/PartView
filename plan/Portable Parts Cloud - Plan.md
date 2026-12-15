# Portable Parts Cloud — Implementation Plan

Draft · 2026-12-14 · for review by the product owner

Portable Parts Cloud (**cloud.portable.parts**) stores Portable Parts, gives each one a short link, and lets the owner come back and edit it. The viewer and the format stay free and work without the cloud.

Items marked **Decision** need the owner's answer before or during that phase. Everything else is a recommendation that can change.

---

## Progress

- **2026-12-14, Phase 1 started:**
  - The `portableparts-cloud` Worker is live at `cloud-staging.portable.parts`, with its D1 database and schema.
  - Sign-in is the temporary username and password, invite-only through a sign-up code, since Cloudflare Access isn't used (owner).
  - The sign-in page and the My parts page are built. My parts shows storage use, the plan note, each part's access, size, update and deletion dates, and lets owners copy a link, make a part public or private, and delete it.
  - R2 is on (owner) with the private bucket `portableparts-cloud-files`.
  - **R2 stays inside the free 10 GB** (owner): uploads that would pass 9.5 GB are refused, and a daily check emails the owner at 8 GB, 9 GB and the cap, from alerts@portable.parts.
  - Deploys: `.github/workflows/cloud.yml` tests and deploys the Worker on every push that changes `cloud/`. **Phase 1 is complete.**
  - **Change agreed after Phase 1 (owner, 2026-12-14):** screens move to Pages and the Worker becomes the `/api/*` JSON API on the same domain (§3); R2 stores only package bytes. The sign-in and My parts pages built in Phase 1 move to Pages at the start of Phase 2.
  - **Abuse protection** (owner):
    - only the custom domain answers (no workers.dev or preview addresses);
    - Worker rate limits on sign-in and part links;
    - a zone rate-limiting rule on `/auth/*` and `/p/*`;
    - Bot Fight Mode;
    - a $1 billing budget alert;
    - Workers stays on the free plan, so a flood stops the service instead of billing.

    Edge caching of public files was left out (owner).

- **2026-12-14, Phase 2 built** (owner's requests):
  - The cloud's screens are a Pages site (`cloud-web/` + the app as viewer); the Worker is now only the `/api/*` JSON API; R2 stores package bytes.
  - **App:** when signed in to the cloud, the header shows **Upload to Cloud** for a part that isn't in the cloud yet (found by a content key), and **In your Cloud** once it is. It isn't hidden in the Share panel. When not signed in, the Share panel ends with a card about the free and Pro plans.
  - **My parts:** an **Upload** button, and dropping files anywhere on the page, bring up the upload card. It takes one `.ppart.html` (its package is uploaded) or loose files (a STEP and its prints, packed into a Portable Part first), checks the plan's per-type limits, and asks for title and public/private.
  - **Viewer:** `/p/<id>` opens the part from its package bytes.
  - **Codec:** stops unpacking past 1 GB (decompression bombs).

- **2026-12-15, Phase 3 built:** Save to Cloud saves edits as a new version under the same link; free keeps 1 version, Pro the last 10 plus versions kept permanently; restore from My parts. The daily cron also removes expired parts and parts deleted over 30 days ago.

## 1. What it does

| Kind of file | Stored as | Who can open it | Search engines |
| --- | --- | --- | --- |
| **Public files** | The Portable Part, unencrypted | Anyone with the link | Kept out (`noindex`, link IDs that can't be guessed, no listing pages) |
| **Private files** | The Portable Part, unencrypted (R2 encrypts its disks) | Only the owner, signed in | Kept out |
| **Encrypted files** | The Portable Part, encrypted in the browser with a password (M6) | Anyone with the link **and** the password; the password is never stored or sent | Kept out |

An encrypted file can also be private. Owners can:
- **upload** a part from the Share panel ("Save to Cloud");
- see **My parts**, a list of their parts;
- **edit** a part: open it, change it, save a new version under the **same link**;
- switch between public and private, rename, download, and delete.

Out of scope for the first release: payments, teams and shared folders, comments and replies (M10), search across parts, and analytics on viewers.

## 2. Requirements carried over from planning

- **R2 stores only package bytes** (owner, 2026-12-14; this replaces the earlier "stored files are HTML"): each version is the binary Portable Part package (`docs/ppf-spec.md` §3), never HTML, so nothing stored can ever run as a page. `.ppart.html` files are built in the browser when someone downloads.
- **No encryption keys on the server**, ever, for encrypted files.
- **Little upkeep:** no servers or containers; managed services only.
- **About $0 a month** at today's size.
- **Privacy:** only minimal logs (no file names, keys or full links). **Analytics (owner, 2026-12-14):** Cloudflare Web Analytics may run on the service's own pages (sign-in, My parts, coming-soon), **never** on anything that shows a part: `/p/<id>`, stored files, downloads. Those responses send `Cache-Control: no-transform` (Cloudflare then can't inject its script) and a security policy that doesn't allow it.

## 3. Architecture (owner, 2026-12-14: screens on Pages, packages in R2)

```
cloud.portable.parts
  ├─ Cloudflare Pages: every screen, static (sign-in, My parts, the viewer = the hosted app)
  └─ /api/*  → Cloudflare Worker (route on the same domain): JSON only
                 ├─ D1 (SQLite)   users, sessions, parts, versions
                 ├─ R2 (private)  package bytes, one object per version
                 └─ daily job     storage check and alert emails; later expiry and reminders
```

- **Pages serves all HTML, CSS and JavaScript**, free and without request limits, so page views never use the Worker's free 100,000 requests a day. The screens call the API with `fetch`.
- **The Worker answers only `/api/*`** and runs the daily job. Its responses are JSON or package bytes, never HTML. Same domain as the screens, so the session cookie needs no cross-site handling.
- **R2 holds only package bytes**, private, reachable only through the API's access checks.

### Uploads and safety

- The app uploads the **package bytes** (the same bytes as a link's `#1.…`, before base64url). The API checks:
  - the header (format version, a known codec, not encrypted unless marked so);
  - the size limits and the 9.5 GB storage cap;
  - that the bytes are a single package.

  It stores the bytes as `application/octet-stream`.
- Nothing stored is HTML, so a malicious upload can't run on the cloud domain. Downloads are sent as attachments, and the viewer only ever reads the bytes as data.
- **Decompression guard:** a tiny package could unpack to a huge size (a "zip bomb"). The viewer stops decompressing past a fixed limit (for example 500 MB) and reports the part as damaged.

### Viewing and downloading

- `/p/<id>` is a static Pages page (the hosted app in cloud mode). It asks `GET /api/parts/<id>/package` for the bytes and opens them with the existing `openPackage`. Private and missing parts answer the same "not found".
- **Download** builds the full self-contained `.ppart.html` in the browser from the bytes (the existing `buildHtmlExport`), so downloaded files work offline as before.
- Part pages and package responses never carry analytics (`Cache-Control: no-transform`, plan §2).

## 4. Data model (D1)

```sql
users    (id, email, name, created_at)                         -- from the sign-in provider
parts    (id, owner_id, title, visibility,                     -- 'public' | 'private'
          encrypted, current_version, bytes, created_at, updated_at, deleted_at)
versions (part_id, n, r2_key, bytes, sha256, created_at)       -- every saved version (r2_key: the package bytes)
```

- **Part IDs:** 22 random base62 characters (about 128 bits), so links can't be guessed. Link: `cloud.portable.parts/p/<id>`.
- **R2 keys:** `parts/<part id>/v<n>.ppart` (package bytes, `application/octet-stream`).
- **Free-file expiry (owner, 2026-12-14):** `parts` gets an `expires_at`, set for free accounts to 90 days after the first upload and cleared on Pro, plus `reminded_at`. A daily scheduled Worker sends the 7-day reminder emails and deletes expired parts (§15).
- **Version history (owner, 2026-12-14):** free accounts keep only the current version. Paid plans keep the last 10, plus any version the owner marks **Keep permanently**; kept versions count towards storage. `versions` gets a `pinned` flag.
- **Delete:** marks the part deleted at once (the link stops working), then removes its R2 files after 30 days, so mistakes can be undone.

## 5. API (Worker)

| Method and path | Who | Does |
| --- | --- | --- |
| `POST /api/parts` | signed in | Body: the package bytes, plus title and visibility. Checks the header, size limits and storage cap, stores the bytes as v1. Returns the ID and link. |
| `PUT /api/parts/:id` | owner | New version, same link. |
| `PATCH /api/parts/:id` | owner | Title, visibility. |
| `DELETE /api/parts/:id` | owner | Deletes (see above). |
| `GET /api/parts` | signed in | My parts. |
| `GET /api/parts/:id/package` | anyone if public; owner if private | The package bytes (`application/octet-stream`), with `X-Robots-Tag: noindex`, `Cache-Control: private, no-transform`. |
| `GET /p/:id` | anyone | **Pages**, not the API: the viewer (the app), which asks the API for the package. A private part shows "Sign in to open". |
| `GET /api/me`, sign-in and sign-out routes | — | Depend on the sign-in choice (§6). |

**On every response**
- `X-Robots-Tag: noindex, nofollow`, plus `robots.txt` blocking `/p/` and `/api/`.
- `Referrer-Policy: no-referrer`.
- The app's strict content security policy.
- Session cookies: `HttpOnly`, `Secure`, `SameSite=Lax`.

**Limits** (owner, 2026-12-14)
- Largest part: **50 MB** packed.
- Storage per free account: **1 GB**.
- **Every file type has its own maximum upload size** (STEP, PDF, DXF, images), set per plan. Suggested for free accounts: STEP 50 MB, PDF 25 MB, DXF 25 MB, each image 10 MB.
- **No content scanning and no "Report this part" link** (owner, 2026-12-14): images are accepted, so any data could be stored as pictures; size limits, storage limits and rate limits are the protection. An admin script (using `cf`) can still remove a part if a legal notice arrives.
- Rate limits on uploads and on file reads per IP (Workers Rate Limiting).

## 6. Sign-in: WorkOS AuthKit (owner, 2026-12-14)

**Built 2026-12-15 (owner):** WorkOS AuthKit replaced the username and password during the preview. As planned, the database was wiped (migration 0008); the invitation code was then removed the same day (owner): anyone may sign up, and the owner gets an email for every new account. Differences from the plan below: two documented HTTP calls instead of the SDK (`cloud/src/workos.ts`), the redirect URI is `https://cloud.portable.parts/api/auth/callback` (the Worker answers only `/api/*`), and no `WORKOS_COOKIE_PASSWORD` is needed because the Worker keeps its own 90-day renewing session. Cost note (owner, 2026-12-15): WorkOS bills users who sign up, sign in or edit their profile in a month, past the first million; long sessions keep returning users from counting.

**Until launch: username and password (owner, 2026-12-14).** (Replaced 2026-12-15, see above.) Development starts with a simple username-and-password sign-in stored in D1, so nothing waits on WorkOS:

- All cloud code asks "who is this user?" through **one sign-in interface**; only that piece changes when WorkOS arrives.
- Passwords are stored as a **single salted SHA-256 hash** (owner: keep it very simple, 2026-12-14), never in plain text; a random salt per user. Sessions are random tokens in D1 behind `HttpOnly`, `Secure` cookies.
- That hash is weak by design. It's acceptable only because these accounts exist on staging behind Cloudflare Access and the database is deleted before WorkOS. Use throwaway passwords.
- This sign-in runs **only on staging, behind Cloudflare Access** (free staff sign-in), so only the owner can reach it. The public `cloud.portable.parts` keeps the coming-soon page.
- **Before launch:** delete the database, recreate the schema fresh, connect WorkOS, then launch. No password accounts carry over.

**At launch:**

**Decided:** WorkOS AuthKit, so that security updates to sign-in are WorkOS's responsibility, not the owner's. (Better Auth, now owned by Vercel, is still a library we'd have to keep updated; Cloudflare has no sign-in product for the public.)

- **Sign-in methods:** Google, Microsoft and GitHub, plus email codes (AuthKit sends them; no passwords stored anywhere). MFA available.
- **Cost:** free up to 1 million monthly active users.
- **How it fits:** the Worker redirects to AuthKit's hosted sign-in page, gets the user back with a code, exchanges it server-side, and sets its own `HttpOnly` session cookie. D1 stores only the WorkOS user ID, email and name.
- **Our part:** a thin integration using WorkOS's official SDK (`@workos-inc/node`, which supports Workers), kept current by Dependabot.
- **Owner setup (Phase 1):**
  1. Create a WorkOS account and enable AuthKit.
  2. Turn on Google, Microsoft and GitHub sign-in, and email codes. WorkOS's own app credentials work in testing; production needs our own Google, Microsoft and GitHub app registrations, which WorkOS's dashboard walks through.
  3. Set the redirect URIs: `https://cloud.portable.parts/auth/callback` and the staging equivalent.
  4. Give the API key and client ID to the Worker as secrets (`WORKOS_API_KEY`, `WORKOS_CLIENT_ID`, and a cookie password `WORKOS_COOKIE_PASSWORD`); they never go in the repo.

## 7. Changes to the app

1. **Hosted build served by the Worker,** with its relative `assets/` paths. The app gets a **cloud mode** when it runs on cloud.portable.parts.
2. **Opening a cloud part** (`/p/<id>`): fetch the file, read `#pkg`, open it with the existing `openPackage`. If the file is encrypted, ask for the password (needs M6).
3. **Share panel:** a **Save to Cloud** tile with Public or Private (and, after M6, a password).
   - **Not signed in:** it opens sign-in.
   - **Saved:** it shows the link and copies it.
   - **Part already in the cloud:** **Save new version** keeps the same link.
4. **My parts** page (`/`, when signed in): title, visibility, size, last change; **Open**, **Copy link**, **Make private or public**, **Download**, **Delete**.
5. **Edit:** the owner opens a part in Author mode from My parts, and saving makes a new version.
6. **M6 encryption** (already the next milestone in the plan): password encryption of packages, needed for encrypted files, and also useful outside the cloud.

## 8. Repository layout

```
cloud/                     the Worker (TypeScript)
  cloudflare.config.ts     Worker, D1, R2, routes (cf CLI)
  src/                     the JSON API, auth, storage cap, daily job
cloud-site/                the cloud's screens on Pages (sign-in, My parts, viewer)
  migrations/              D1 schema
  test/                    API tests (Workers test runner)
src/cloud/                 the app's cloud client: save, list, open, sign-in state
.github/workflows/cloud.yml  build the hosted app → deploy the Worker (on changes to cloud/ or src/)
```

**Environments**
- **Production:** `cloud.portable.parts`.
- **Staging:** `cloud-staging.portable.parts`, with its own D1 database and R2 bucket. Every push deploys staging; production deploys from a tag or by hand.

## 9. Phases

| Phase | Delivers | Main work |
| --- | --- | --- |
| **0. Decisions** | Answers to the Decisions here | Done, except whether to form a company before launch |
| **1. Foundation** | `cloud-staging` running behind Cloudflare Access, the D1 schema, the R2 bucket, temporary username-and-password sign-in, deploy workflow | `cf init` in `cloud/`, the sign-in interface, the workflow and a Workers deploy token |
| **2. Public and private files** | Save to Cloud from the app, `/p/<id>` viewer, My parts, public/private, delete, size and storage limits | The API, the app's cloud client, the Share panel tile, My parts |
| **3. Editing and versions** | Save new version under the same link, version list, restore | `PUT`, versions UI |
| **4. Encrypted files (M6)** | Password-protected files in the cloud and in normal links and HTML files | M6 in the codec (AES-256-GCM, PBKDF2 600,000), password prompt, golden vectors |
| **5. Plans and payments** | Pro at $3.99 a month or $36 a year; free files expire 90 days after upload; reminder emails 7 days before | Merchant of record checkout and webhook, plan limits, the daily expiry job, Cloudflare Email Service |
| **6. Launch** | Switch sign-in to WorkOS (delete the database and recreate it first), Terms of Service, Privacy Policy, rate limits, backups, web-filter categorisation, the Worker replaces the coming-soon page, "Coming soon" comes off the home page | WorkOS setup, legal pages and contact addresses, an admin script using `cf` to remove a part |
| **7. Later** | A team plan, a separate files domain if needed, M10 replies | — |

The home page's "Coming soon" stays until Phase 5. Until then, cloud.portable.parts shows a **coming-soon page** (owner, 2026-12-14).

## 10. Testing

- **API:** unit and integration tests in the Workers test runner, with local D1 and R2 (`cf dev`).
- **Security tests:**
  - a private part returns 404 to anyone but its owner;
  - uploads that aren't a valid package are refused, and stored objects are only ever package bytes;
  - a package that would unpack past the size limit is reported as damaged;
  - oversized or damaged packages are refused;
  - IDs aren't guessable;
  - `noindex` is on every response.
- **End to end:** Playwright against staging. Sign in with a test account, save, open signed out (public), get refused (private), edit, and check the link still opens the new version.
- **The free viewer's existing tests** keep running unchanged.

## 11. Costs (today's size)

| Service | Cost |
| --- | --- |
| Workers, D1, R2 (free tiers: 100k requests a day, 5 GB D1, 10 GB R2, free R2 downloads) | $0 |
| WorkOS AuthKit (up to 1 million users) | $0 |
| Domain (already bought) | — |
| **Total** | **$0 a month** until usage passes the free tiers; then the Workers paid plan at $5 a month |

## 12. Risks

| Risk | Handling |
| --- | --- |
| Malicious uploads (HTML with script, malware disguised as parts, decompression bombs) | Only package bytes are stored, never HTML; the viewer reads them as data and stops unpacking past a size limit; downloads are attachments; an admin script removes a part on a legal notice |
| A private part leaking through a guessed link | Access is checked in the Worker on every request, not hidden behind the link alone |
| Lost passwords for encrypted parts | Can't be recovered, by design; say so clearly when setting one |
| Abuse as free file hosting | Size limits, storage quotas, rate limits, only valid Portable Parts accepted |
| Corporate firewalls blocking a new domain | Ask the main web filters to categorise portable.parts |
| Free-tier limits reached suddenly | Alerts in Cloudflare; moving to the $5 Workers plan is a single switch |

## 13. Decisions for the owner

1. ~~Sign-in~~: WorkOS AuthKit (§6).
2. ~~Limits~~: 50 MB per part, 1 GB per free account.
3. ~~Version history~~: free, current only; paid, last 10 plus versions kept permanently.
4. ~~Before launch~~: a coming-soon page at cloud.portable.parts.
5. **Legal:** the owner wants to run the service anonymously. Recommended: operate through a company (an LLC in a state that keeps owners private, with a registered-agent service), sell through a merchant of record, and name the company and a contact address in the Terms and Privacy Policy (§14). Decision: whether to form the company before launch.
6. ~~Paid plans~~: Pro at $3.99 a month or $36 a year; free files deleted 90 days after first upload, with a reminder email 7 days before (§15).

## 14. Running it anonymously (general information, not legal advice)

- **Why documents name someone:** the Privacy Policy must say who is responsible for the personal data (GDPR requires this for users in the EU and UK), and to keep copyright safe-harbour protection in the US the service needs a designated agent for copyright notices, registered with the Copyright Office. Both can be a **company and its contact address**; neither needs your personal name on the site.
- **A company keeps your name off the site:** an LLC formed in a state that doesn't publish owners (for example Wyoming or New Mexico), with a **registered-agent service** providing the public address, about $100–300 to set up and a similar yearly cost.
- **Payments stay anonymous to customers:** a **merchant of record** (Paddle, Lemon Squeezy or Polar) is the seller on every receipt and handles sales tax; customers never see you. The payment company, WorkOS and Cloudflare will still know who you are, since they verify account owners.
- **Contact address:** a role address such as `legal@portable.parts` and `privacy@portable.parts` (Cloudflare Email Routing forwards them for free).

## 15. Paid plans: proposal

**What a paid user costs us:** storage is about $0.015 per GB per month on R2, and downloads are free, so even a full 25 GB account costs about $0.40 a month. The real cost is the **payment fee**: merchants of record charge about 5% plus $0.50 per payment.

| Price | Fee per payment | You keep | Fee share |
| --- | --- | --- | --- |
| $3 a month | ~$0.65 | ~$2.35 | ~22% |
| $5 a month | ~$0.75 | ~$4.25 | ~15% |
| $36 a year ($3/mo) | ~$2.30 | ~$33.70 | ~6% |
| $48 a year ($4/mo) | ~$2.90 | ~$45.10 | ~6% |

**Decided (owner, 2026-12-14): one paid plan, "Pro", at $3.99 a month or $36 a year ($3 a month).**

| | **Free** | **Pro: $3.99 a month, or $36 a year** |
| --- | --- | --- |
| Public, private and encrypted files | Yes | Yes |
| How long files stay | **Deleted 90 days after the part was first uploaded** | Kept while the plan is active |
| Storage | 1 GB | 25 GB |
| Largest part | 50 MB | 250 MB |
| Per-type limits | STEP 50 MB, PDF 25 MB, DXF 25 MB, image 10 MB | STEP 250 MB, PDF 100 MB, DXF 100 MB, image 25 MB |
| Version history | Current version only | Last 10, plus versions kept permanently |

- **What you keep:** about $3.29 a month on the monthly price (fees ~18%), about $33.70 a year on the yearly price (fees ~6%). Hosting a full Pro account costs about $0.40 a month.
- **Free-file expiry rules:**
  - The 90 days count from the part's **first upload** (owner, 2026-12-14); saving new versions doesn't extend them.
  - **Changed 2026-12-15 (owner): no reminder email.** Emailing users needs Workers Paid, so My parts shows a warning for files due within 7 days, with their dates and a Download button, and marks those dates in red. The original plan was: My parts shows each free file's expiry date, and the owner gets a **reminder email 7 days before** deletion (owner, 2026-12-14), sent with Cloudflare Email Service from `noreply@portable.parts` (SPF, DKIM and DMARC set up for the domain). The email names the part, the date and the Pro option; it goes to the address WorkOS has for the user.
  - An expired link shows a page explaining that the part was shared on the free plan and has expired, and to ask the sender for a new link.
  - Upgrading removes the expiry from every file; when Pro ends, files return to the free rules with 90 days counted from that day.
  - The rule depends on the plan, not on whether a file is public, private or encrypted.
- **Storage limits still apply on Free**, since 90 days of uploads can still add up.
- **The viewer and the format stay free forever**, so nothing that already works becomes paid.
