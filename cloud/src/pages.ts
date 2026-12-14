/**
 * Server-rendered pages: sign-in and My parts. Styles and the small script are served from
 * /static/ so the content security policy can forbid inline code.
 */
import type { User } from "./auth.ts";

export function esc(s: unknown): string {
	return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const LOGO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 21 7v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>`;

function layout(title: string, body: string, user: User | null = null): string {
	const account = user
		? `<div class="account"><span class="who">${esc(user.username)}</span>
			<form method="post" action="/auth/logout"><button class="btn quiet" type="submit">Sign out</button></form></div>`
		: "";
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} · Portable Parts Cloud</title>
<link rel="icon" href="https://portable.parts/assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/static/app.css">
<script src="/static/app.js" defer></script>
</head>
<body>
<header class="top"><div class="wrap">
	<a class="logo" href="/">${LOGO}<span>Portable Parts <em>Cloud</em></span></a>
	${account}
</div></header>
<main>${body}</main>
</body>
</html>`;
}

export function loginPage(opts: { mode: "signin" | "signup"; error?: string; username?: string }): string {
	const signup = opts.mode === "signup";
	const error = opts.error ? `<p class="error" role="alert">${esc(opts.error)}</p>` : "";
	return layout(
		signup ? "Create an account" : "Sign in",
		`<div class="wrap narrow">
	<h1>${signup ? "Create an account" : "Sign in"}</h1>
	<p class="lede">${signup ? "Keep your Portable Parts in one place and share them with a short link." : "Welcome back. Your parts are waiting."}</p>
	${error}
	<form class="card" method="post" action="${signup ? "/auth/signup" : "/auth/login"}">
		<label>Username
			<input name="username" autocomplete="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9_\\-]{3,32}" value="${esc(opts.username ?? "")}" autofocus>
		</label>
		<label>Password
			<input name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" required minlength="8" maxlength="200">
		</label>
		${
			signup
				? `<label>Sign-up code
			<input name="code" autocomplete="off" required>
			<small>Accounts are invite-only while the cloud is in testing.</small>
		</label>`
				: ""
		}
		<button class="btn primary" type="submit">${signup ? "Create account" : "Sign in"}</button>
	</form>
	<p class="switch">${
		signup
			? `Already have an account? <a href="/login">Sign in</a>`
			: `New here? <a href="/signup">Create an account</a>`
	}</p>
	<p class="note">Testing version: accounts and parts made now will be deleted before launch.</p>
</div>`,
	);
}

export interface PartRow {
	id: string;
	title: string;
	visibility: "public" | "private";
	encrypted: number;
	bytes: number;
	updated_at: number;
	expires_at: number | null;
}

export function formatBytes(n: number): string {
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
	if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
	return `${Number((n / 1024 ** 3).toFixed(2))} GB`;
}

function formatDate(ms: number): string {
	return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export const FREE_STORAGE = 1024 ** 3;
export const PRO_STORAGE = 25 * 1024 ** 3;

export function myPartsPage(user: User, parts: PartRow[], origin: string, flash?: string): string {
	const used = parts.reduce((n, p) => n + p.bytes, 0);
	const limit = user.plan === "pro" ? PRO_STORAGE : FREE_STORAGE;
	const pct = Math.min(100, Math.round((used / limit) * 100));
	// A sliver shows as soon as anything is stored, so the bar never looks unused.
	const barWidth = used > 0 ? Math.max(1, Math.min(100, (used / limit) * 100)) : 0;
	const rows = parts
		.map((p) => {
			const link = `${origin}/p/${p.id}`;
			const access = `<span class="tag ${p.visibility}">${p.visibility === "public" ? "Public" : "Private"}</span>${p.encrypted ? `<span class="tag encrypted">Encrypted</span>` : ""}`;
			const expires = p.expires_at ? formatDate(p.expires_at) : "While Pro is active";
			const flip = p.visibility === "public" ? "private" : "public";
			return `<tr>
	<td class="title"><a href="/p/${esc(p.id)}">${esc(p.title)}</a></td>
	<td>${access}</td>
	<td class="num" data-label="Size">${formatBytes(p.bytes)}</td>
	<td data-label="Updated">${formatDate(p.updated_at)}</td>
	<td data-label="${p.expires_at ? "Deleted on" : "Kept"}">${expires}</td>
	<td class="actions"><div class="acts">
		<button class="btn small" type="button" data-copy="${esc(link)}">Copy link</button>
		<form method="post" action="/parts/${esc(p.id)}/visibility"><input type="hidden" name="visibility" value="${flip}"><button class="btn small" type="submit">Make ${flip}</button></form>
		<form method="post" action="/parts/${esc(p.id)}/delete" data-confirm="Delete “${esc(p.title)}”? Its link stops working straight away."><button class="btn small danger" type="submit">Delete</button></form>
	</div></td>
</tr>`;
		})
		.join("\n");
	const table = parts.length
		? `<table class="parts">
	<thead><tr><th>Part</th><th>Access</th><th class="num">Size</th><th>Updated</th><th>${user.plan === "pro" ? "Kept" : "Deleted on"}</th><th><span class="sr">Actions</span></th></tr></thead>
	<tbody>${rows}</tbody>
</table>`
		: `<div class="empty">
	<h2>No parts yet</h2>
	<p>Make a Portable Part in the app, then save it to the cloud from the Share panel. It will show up here with its link.</p>
	<p class="soon">Saving from the app is the next step being built.</p>
</div>`;
	const planNote =
		user.plan === "pro"
			? "Pro plan: 25 GB, files kept while your plan is active."
			: "Free plan: 1 GB, and each file is deleted 90 days after you upload it. Pro keeps files and holds 25 GB, for $3.99 a month or $36 a year.";
	return layout(
		"My parts",
		`<div class="wrap">
	<div class="heading">
		<h1>My parts</h1>
		<a class="btn primary" href="https://portable.parts/PortableParts.ppart.html">Make a Portable Part</a>
	</div>
	${flash ? `<p class="flash" role="status">${esc(flash)}</p>` : ""}
	<section class="usage" aria-label="Storage">
		<svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label="${pct}% used"><rect width="100" height="8" class="track"/><rect width="${barWidth}" height="8" class="fill"/></svg>
		<p><strong>${formatBytes(used)}</strong> of ${formatBytes(limit)} used · ${planNote}</p>
	</section>
	${table}
</div>`,
		user,
	);
}

export function notFoundPage(user: User | null, message = "This page doesn't exist.", heading = "Not found"): string {
	return layout(
		heading,
		`<div class="wrap narrow"><h1>${esc(heading)}</h1><p class="lede">${esc(message)}</p><p><a href="/">Go to My parts</a></p></div>`,
		user,
	);
}

export function partPlaceholder(user: User | null, title: string): string {
	return layout(
		title,
		`<div class="wrap narrow"><h1>${esc(title)}</h1><p class="lede">Opening parts in the cloud viewer is the next step being built. For now, open parts in the <a href="https://portable.parts/PortableParts.ppart.html">Portable Parts app</a>.</p><p><a href="/">Back to My parts</a></p></div>`,
		user,
	);
}

export const APP_JS = `
document.addEventListener('click', async (e) => {
	const b = e.target.closest('[data-copy]');
	if (!b) return;
	try {
		await navigator.clipboard.writeText(b.dataset.copy);
		const was = b.textContent;
		b.textContent = 'Copied';
		setTimeout(() => (b.textContent = was), 1500);
	} catch {
		prompt('Copy this link:', b.dataset.copy);
	}
});
document.addEventListener('submit', (e) => {
	const msg = e.target.dataset && e.target.dataset.confirm;
	if (msg && !confirm(msg)) e.preventDefault();
});
`;

export const APP_CSS = `
:root{--black:#000;--white:#fff;--blue:#1e4bff;--blue-deep:#1238d1;--steel:#6b7480;--tint:#e6ecff;--line:#d9dee8;--red:#c62828;
--din:Bahnschrift,'DIN Alternate','DIN Next','D-DIN','Roboto Condensed','Arial Narrow',sans-serif;
--body:system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif}
*{box-sizing:border-box}
body{margin:0;color:var(--black);font:16px/1.55 var(--body);-webkit-font-smoothing:antialiased;background:#fff}
a{color:var(--blue)}
.wrap{max-width:1100px;margin:0 auto;padding:0 24px}
.wrap.narrow{max-width:460px}
.top{border-bottom:1px solid var(--tint);background:#fff}
.top .wrap{display:flex;align-items:center;gap:16px;height:68px}
.logo{display:flex;align-items:center;gap:10px;color:var(--black);text-decoration:none;font:700 21px/1 var(--din);white-space:nowrap;margin-right:auto}
.logo svg{width:26px;height:26px;color:var(--blue)}
.logo em{font-style:normal;color:var(--blue)}
.account{display:flex;align-items:center;gap:12px}
.account form{margin:0}
.who{color:var(--steel);font-size:15px}
main{padding:48px 0 80px}
h1{margin:0;font:700 clamp(32px,5vw,44px)/1.05 var(--din);letter-spacing:-.01em}
h2{font:700 24px/1.2 var(--din);margin:0}
.lede{color:#3a3f47;font-size:18px;margin:12px 0 24px}
.btn{display:inline-flex;align-items:center;justify-content:center;height:40px;padding:0 16px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--black);font:600 15px/1 var(--body);text-decoration:none;white-space:nowrap;cursor:pointer;flex:none}
.btn:hover{border-color:var(--blue)}
.btn.primary{background:var(--blue);border-color:var(--blue);color:#fff;height:46px;padding:0 22px;font-family:var(--din);font-size:17px;box-shadow:0 3px 0 var(--blue-deep)}
.btn.quiet{border-color:transparent;color:var(--steel)}
.btn.small{height:32px;padding:0 10px;font-size:13px}
.btn.danger{color:var(--red)}
.btn.danger:hover{border-color:var(--red)}
.card{display:grid;gap:16px;padding:24px;border:1px solid var(--line);border-radius:10px}
label{display:grid;gap:6px;font-weight:600;font-size:15px}
label small{font-weight:400;color:var(--steel)}
input{height:44px;padding:0 12px;border:1px solid var(--line);border-radius:6px;font:16px var(--body)}
input:focus{outline:3px solid var(--tint);border-color:var(--blue)}
.card .btn.primary{width:100%;margin-top:4px}
.switch{margin-top:18px}
.note{color:var(--steel);font-size:14px;margin-top:28px}
.error{padding:12px 14px;border-radius:6px;background:#fdecea;color:var(--red);font-weight:600}
.flash{padding:12px 14px;border-radius:6px;background:var(--tint);color:var(--blue-deep);font-weight:600}
.heading{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.usage{margin:24px 0 28px}
.usage .bar{display:block;width:100%;height:8px;border-radius:4px}
.usage .bar .track{fill:var(--tint)}
.usage .bar .fill{fill:var(--blue)}
.usage p{margin:10px 0 0;color:#3a3f47;font-size:15px}
table.parts{width:100%;border-collapse:collapse}
.parts th,.parts td{padding:12px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
.parts th{font:700 12px/1.2 var(--body);color:var(--steel);text-transform:uppercase;letter-spacing:.05em}
.parts .num{text-align:right;white-space:nowrap}
.parts .title a{font-weight:600;color:var(--black);text-decoration:none}
.parts .title a:hover{color:var(--blue)}
.parts .acts{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
.parts .acts form{margin:0}
.tag{display:inline-block;margin-right:6px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap}
.tag.public{background:#e3f6e8;color:#1b6e34}
.tag.private{background:#eef0f4;color:#3a3f47}
.tag.encrypted{background:var(--tint);color:var(--blue-deep)}
.empty{padding:48px 24px;border:2px dashed var(--line);border-radius:12px;text-align:center}
.empty p{max-width:520px;margin:12px auto 0;color:#3a3f47}
.empty .soon{color:var(--steel);font-size:14px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media (max-width:760px){
	.parts thead{display:none}
	.parts,.parts tbody,.parts tr,.parts td{display:block}
	.parts tr{padding:12px 0;border-bottom:1px solid var(--line)}
	.parts td{border:0;padding:3px 0}
	.parts td[data-label]::before{content:attr(data-label) ": ";color:var(--steel)}
	.parts .num{text-align:left}
	.parts .acts{justify-content:flex-start;margin-top:8px}
	.who{display:none}
}
`;
