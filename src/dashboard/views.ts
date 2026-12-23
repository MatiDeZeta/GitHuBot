import { DISPLAY_MODES, type DisplayMode } from "../bot/render/template.js";
import { THEME_IDS, type ThemeId } from "../bot/render/theme.js";
import {
	DEFAULT_ENABLED_EVENTS,
	EVENT_CATEGORIES,
	EVENT_TYPES,
	type EventType,
	eventsInCategory,
} from "../config/events.js";
import type {
	AuditEntry,
	DayOutcomes,
	DeliveryLogEntry,
	DeliveryOutcome,
	GuildSettings,
	TrackedRepo,
} from "../db/types.js";
import {
	type AppLocale,
	categoryLabel,
	eventDescription,
	eventLabel,
	SUPPORTED_LOCALES,
} from "../i18n/index.js";
import { VERSION } from "../version.js";
import { ASSETS } from "./assets.js";
import { deliveryChart, legend, sparkline } from "./charts.js";
import type { DirectoryChannel, GuildDirectory } from "./directory.js";
import { escapeHtml } from "./html.js";
import type { DashboardSession } from "./session.js";
import {
	ACTIVITY_DAYS,
	channelLabel,
	explainError,
	headline,
	healthOf,
	type RepoHealth,
	type RepoView,
	received,
	SUMMARY_DAYS,
	slugOf,
	sumDays,
	totals,
	troubleOf,
} from "./status.js";

export { escapeHtml } from "./html.js";

/**
 * Server-rendered so the dashboard needs no build step, no bundler and no CDN.
 * Nothing here emits a `style` attribute or an inline script: the stylesheet and
 * the one script are separate files, which is what lets the CSP forbid both.
 */

/** Rows per page of the delivery log. */
export const LOG_PAGE_SIZE = 50;

/** One-click selections on the events page. */
export const PRESETS: Record<string, readonly EventType[]> = {
	minimal: ["push", "release"],
	standard: DEFAULT_ENABLED_EVENTS,
	everything: EVENT_TYPES,
};

const esc = escapeHtml;

// ------------------------------------------------------------------- icons --

function svg(paths: string, size = 16): string {
	return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const ICON = {
	mark: (size = 20) =>
		svg(
			'<path d="M4 5.5h9a4 4 0 0 1 0 8H9"/><path d="M11.5 11 9 13.5 11.5 16"/><rect x="2.5" y="16.5" width="19" height="5" rx="1.5"/>',
			size,
		),
	home: svg('<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/>'),
	repo: svg('<path d="M5 4h13a1 1 0 0 1 1 1v15H6a2 2 0 0 1 0-4h13"/><path d="M5 4v14"/>'),
	pulse: svg('<path d="M3 12h4l3-8 4 16 3-8h4"/>'),
	gear: svg(
		'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
	),
	plus: svg('<path d="M12 5v14M5 12h14"/>'),
	pause: svg(
		'<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
	),
	play: svg('<path d="m7 4 13 8-13 8z"/>'),
	send: svg('<path d="m22 2-7 20-4-9-9-4z"/>'),
	alert: svg(
		'<path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
	),
	check: svg('<path d="m5 12 5 5L20 7"/>'),
	info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
	chevron: svg('<path d="m6 9 6 6 6-6"/>', 14),
	out: svg('<path d="M9 21H5V3h4M16 17l5-5-5-5M21 12H9"/>'),
	clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
	out_link: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', 14),
};

// ----------------------------------------------------------------- helpers --

export function relativeTime(date: Date | null, now = Date.now()): string {
	if (!date) return "never";
	const seconds = Math.round((now - date.getTime()) / 1000);
	if (seconds < 60) return seconds <= 1 ? "just now" : `${seconds}s ago`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	return `${Math.floor(hours / 24)}d ago`;
}

export function formatUptime(ms: number): string {
	const minutes = Math.floor(ms / 60000);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	if (days > 0) return `${days}d ${hours % 24}h`;
	if (hours > 0) return `${hours}h ${minutes % 60}m`;
	return `${minutes}m`;
}

function num(value: number): string {
	return value.toLocaleString("en-US");
}

function plural(count: number, one: string, many = `${one}s`): string {
	return `${num(count)} ${count === 1 ? one : many}`;
}

/** Relative for reading, exact on hover and for assistive technology. */
function when(date: Date | null): string {
	if (!date) return '<span class="faint">never</span>';
	const iso = date.toISOString();
	return `<time datetime="${iso}" title="${iso.replace("T", " ").slice(0, 19)} UTC">${relativeTime(date)}</time>`;
}

const HEALTH: Record<RepoHealth, { label: string; tone: string }> = {
	ok: { label: "Posting", tone: "ok" },
	waiting: { label: "Not connected", tone: "info" },
	failing: { label: "Can't post", tone: "bad" },
	paused: { label: "Paused", tone: "warn" },
};

function healthBadge(health: RepoHealth): string {
	const { label, tone } = HEALTH[health];
	return `<span class="badge ${tone}"><i></i>${label}</span>`;
}

/** Stable per-name colour: the same repository or server always gets the same tile. */
function tileClass(name: string): string {
	let hash = 0;
	for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
	return `t${hash % 8}`;
}

/**
 * From the repository name, not the owner: every repo in a server usually shares
 * an owner, so owner initials collide. `api-gateway` becomes "AG".
 */
function initials(name: string): string {
	const parts = name.split(/[^a-zA-Z0-9]+/).filter(Boolean);
	const letters =
		parts.length > 1
			? `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`
			: (parts[0] ?? name).slice(0, 2);
	return (letters || "?").toUpperCase();
}

function tile(name: string, options: { large?: boolean; off?: boolean } = {}): string {
	const classes = ["tile", options.off ? "off" : tileClass(name), options.large ? "lg" : ""];
	return `<span class="${classes.filter(Boolean).join(" ")}" aria-hidden="true">${esc(initials(name))}</span>`;
}

export function guildPath(guildId: string, rest = ""): string {
	return `/dashboard/g/${encodeURIComponent(guildId)}${rest}`;
}

export function repoPath(repo: Pick<TrackedRepo, "guildId" | "owner" | "repo">, rest = ""): string {
	return `${guildPath(repo.guildId)}/r/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}${rest}`;
}

function csrfField(session: DashboardSession): string {
	return `<input type="hidden" name="csrf" value="${esc(session.csrfToken)}">`;
}

interface Choice {
	value: string;
	label: string;
	/** Consecutive entries with the same group share a heading. */
	group?: string;
}

function options(entries: readonly Choice[], selected: string | null | undefined): string {
	let open: string | undefined;
	let out = "";
	for (const { value, label, group } of entries) {
		if (group !== open) {
			if (open) out += "</optgroup>";
			if (group) out += `<optgroup label="${esc(group)}">`;
			open = group;
		}
		out += `<option value="${esc(value)}"${value === (selected ?? "") ? " selected" : ""}>${esc(label)}</option>`;
	}
	return open ? `${out}</optgroup>` : out;
}

// ------------------------------------------------------------------- shell --

export type NavId = "overview" | "repos" | "activity" | "history" | "settings";

/** `system` follows the browser; the other two are the reader's own choice. */
export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export interface Shell {
	session: DashboardSession;
	guildId: string;
	active: NavId;
	theme: ThemeChoice;
	/** Where a GET shows this page again: for live updates and after a theme change. */
	path: string;
	repos: RepoView[];
}

export interface Notice {
	kind: "ok" | "bad" | "warn" | "info";
	text: string;
}

function document_(title: string, body: string, theme: ThemeChoice, bodyAttributes = ""): string {
	return `<!doctype html><html lang="en"${theme === "system" ? "" : ` data-theme="${theme}"`}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title><link rel="icon" type="image/svg+xml" href="${ASSETS.icon.path}"><link rel="stylesheet" href="${ASSETS.css.path}"></head><body${bodyAttributes}>${body}<script src="${ASSETS.js.path}" defer></script></body></html>`;
}

const THEME_CHOICE_LABEL: Record<ThemeChoice, string> = {
	system: "System",
	light: "Light",
	dark: "Dark",
};

function accountMenu(shell: Shell): string {
	const { session, theme } = shell;
	const avatar = session.avatarUrl
		? `<img class="avatar" src="${esc(session.avatarUrl)}" alt="" width="28" height="28" referrerpolicy="no-referrer">`
		: tile(session.username);
	return `<details class="pop account">
		<summary>${avatar}<span class="truncate grow">${esc(session.username)}</span><span class="sr">, account and theme</span>${ICON.chevron}</summary>
		<div class="menu">
			<form method="post" action="/dashboard/theme" data-theme-form>${csrfField(session)}<input type="hidden" name="back" value="${esc(shell.path)}">
				<div class="menulabel" id="theme-label">Theme</div>
				<div class="seg" role="group" aria-labelledby="theme-label">${THEME_CHOICES.map(
					(choice) =>
						`<button type="submit" name="theme" value="${choice}" aria-pressed="${choice === theme}">${THEME_CHOICE_LABEL[choice]}</button>`,
				).join("")}</div>
			</form>
			<form method="post" action="/dashboard/logout">${csrfField(session)}<button class="item" type="submit">${ICON.out}Sign out</button></form>
		</div>
	</details>`;
}

function sidebar(shell: Shell): string {
	const { session, guildId, active } = shell;
	const current = session.guilds.find((guild) => guild.id === guildId);
	const name = current?.name ?? "Unknown server";
	const failing = shell.repos.filter((view) => healthOf(view) === "failing").length;

	const servers = session.guilds
		.map(
			(guild) =>
				`<a href="${guildPath(guild.id)}"${guild.id === guildId ? ' aria-current="true"' : ""}>${tile(guild.name)}<span class="truncate">${esc(guild.name)}</span></a>`,
		)
		.join("");

	const link = (id: NavId, href: string, icon: string, label: string, badge = "") =>
		`<a href="${href}"${active === id ? ' aria-current="page"' : ""}>${icon}<span>${label}</span>${badge}</a>`;

	return `<header class="side">
		<a class="brand" href="/dashboard">${ICON.mark()}<span class="word">GitHuBot</span><span class="ver">v${esc(VERSION)}</span></a>
		<details class="pop switch">
			<summary>${tile(name)}<span class="truncate grow">${esc(name)}</span><span class="sr">, switch server</span>${ICON.chevron}</summary>
			<div class="menu">${servers}</div>
		</details>
		<nav class="nav" aria-label="Server">
			${link("overview", guildPath(guildId), ICON.home, "Overview")}
			${link(
				"repos",
				guildPath(guildId, "/repos"),
				ICON.repo,
				"Repositories",
				failing > 0
					? `<span class="n bad" title="${plural(failing, "repository", "repositories")} can't post">${failing}</span>`
					: `<span class="n">${shell.repos.length}</span>`,
			)}
			${link("activity", guildPath(guildId, "/activity"), ICON.pulse, "Deliveries")}
			${link("history", guildPath(guildId, "/history"), ICON.clock, "History")}
			${link("settings", guildPath(guildId, "/settings"), ICON.gear, "Settings")}
		</nav>
		${accountMenu(shell)}
	</header>`;
}

/** Asked before a form with `data-confirm` is sent. Filled in by the script. */
const CONFIRM_DIALOG = `<dialog id="confirm" class="dialog" aria-labelledby="confirm-text"><form method="dialog"><p id="confirm-text"></p><div class="row end"><button class="btn" type="submit" value="cancel">Cancel</button><button class="btn primary" type="submit" value="ok" id="confirm-ok">Continue</button></div></form></dialog>`;

/** `every`: seconds between live updates, for pages with something to wait for. */
function page(shell: Shell, title: string, body: string, every = 20): string {
	return document_(
		`${title} · GitHuBot`,
		`<a class="skip" href="#main">Skip to content</a><div class="app">${sidebar(shell)}<main class="main" id="main" tabindex="-1"><div class="page">${body}</div></main></div>${CONFIRM_DIALOG}`,
		shell.theme,
		` data-refresh="${esc(shell.path)}" data-every="${every}"`,
	);
}

function banner(notice: Notice | null): string {
	if (!notice) return "";
	const icon = notice.kind === "ok" ? ICON.check : notice.kind === "info" ? ICON.info : ICON.alert;
	return `<div class="banner ${notice.kind}" role="status">${icon}<div>${esc(notice.text)}</div></div>`;
}

function header(title: string, sub: string, actions = ""): string {
	return `<div class="head"><div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ""}</div>${actions ? `<div class="row wrap">${actions}</div>` : ""}</div>`;
}

/** Hidden until the script is running, because without it nothing updates by itself. */
const LIVE_PILL = '<span class="live" hidden><i></i><span>Live</span></span>';

function addButton(shell: Shell): string {
	return `<a class="btn primary" href="${guildPath(shell.guildId, "/repos/new")}">${ICON.plus}Add repository</a>`;
}

// --------------------------------------------------------------- log table --

const OUTCOME: Record<DeliveryOutcome, { label: string; tone: string }> = {
	delivered: { label: "Posted", tone: "ok" },
	filtered: { label: "Filtered", tone: "dim" },
	disabled: { label: "Event off", tone: "dim" },
	paused: { label: "Paused", tone: "dim" },
	no_message: { label: "Nothing to post", tone: "dim" },
	unsupported: { label: "Unsupported", tone: "dim" },
	ping: { label: "Ping", tone: "info" },
	bad_channel: { label: "Failed", tone: "bad" },
	failed: { label: "Failed", tone: "bad" },
};

const OUTCOME_HELP: Partial<Record<DeliveryOutcome, string>> = {
	no_message: "Nothing in it worth a message.",
	unsupported: "GitHuBot has no message for this event.",
	ping: "GitHub's hello when a webhook is created. The secret matches.",
};

const FILTER_DETAIL: Record<string, string> = {
	branch: "Dropped by the branch filter.",
	label: "Dropped by the label filter.",
	actor: "From an ignored author.",
};

function outcomeDetail(row: DeliveryLogEntry): string {
	if (row.outcome === "filtered" && row.detail) {
		return FILTER_DETAIL[row.detail] ?? row.detail;
	}
	if (row.outcome === "failed" || row.outcome === "bad_channel") {
		return explainError(row.detail) ?? row.detail ?? "";
	}
	return row.detail ?? OUTCOME_HELP[row.outcome] ?? "";
}

function logTable(
	rows: DeliveryLogEntry[],
	repos: Map<string, TrackedRepo> | null,
	emptyText: string,
): string {
	if (rows.length === 0) {
		return `<div class="empty"><p>${esc(emptyText)}</p></div>`;
	}
	const body = rows
		.map((row) => {
			const outcome = OUTCOME[row.outcome];
			const repo = repos?.get(row.trackingId);
			const detail = outcomeDetail(row);
			return `<tr>
				<td class="ev"><span class="mono"><b>${esc(row.event)}</b>${row.action ? `<span class="muted">.${esc(row.action)}</span>` : ""}</span>${detail ? `<small>${esc(detail)}</small>` : ""}</td>
				${repos ? `<td class="rp">${repo ? `<a class="link mono" href="${repoPath(repo)}">${esc(slugOf(repo))}</a>` : '<span class="faint">removed</span>'}</td>` : ""}
				<td class="oc tight"><span class="badge ${outcome.tone}">${outcome.label}</span></td>
				<td class="wh tight muted">${when(row.createdAt)}</td>
			</tr>`;
		})
		.join("");
	return `<table class="table log${repos ? " multi" : ""}"><thead><tr><th>Event</th>${repos ? "<th>Repository</th>" : ""}<th>Outcome</th><th>When</th></tr></thead><tbody>${body}</tbody></table>`;
}

/** What the log can be narrowed to: a kind of result, or one exact reason. */
export const LOG_FILTERS: Record<
	string,
	{ label: string; group?: string; outcomes: readonly DeliveryOutcome[] }
> = {
	delivered: { label: "Posted", outcomes: ["delivered"] },
	failed: { label: "Failed", outcomes: ["failed", "bad_channel"] },
	skipped: {
		label: "Skipped",
		outcomes: ["filtered", "disabled", "paused", "no_message", "unsupported"],
	},
	filtered: { label: "Filtered", group: "Skipped because", outcomes: ["filtered"] },
	disabled: { label: "Event off", group: "Skipped because", outcomes: ["disabled"] },
	paused: { label: "Paused", group: "Skipped because", outcomes: ["paused"] },
	no_message: { label: "Nothing to post", group: "Skipped because", outcomes: ["no_message"] },
	unsupported: { label: "Unsupported", group: "Skipped because", outcomes: ["unsupported"] },
	ping: { label: "Ping", group: "Setup", outcomes: ["ping"] },
};

const OUTCOME_CHOICES: Choice[] = [
	{ value: "", label: "Any outcome" },
	...Object.entries(LOG_FILTERS).map(([value, { label, group }]) => ({
		value,
		label,
		...(group ? { group } : {}),
	})),
];

export interface LogFilter {
	outcome: string;
	event: string;
	/** `owner/repo`, only where the log spans several. */
	repo: string;
	/** Set while looking at an older page. */
	before: number | null;
	nextBefore: number | null;
	/** Event names there are entries for. */
	events: string[];
}

export const NO_LOG_FILTER: LogFilter = {
	outcome: "",
	event: "",
	repo: "",
	before: null,
	nextBefore: null,
	events: [],
};

function isFiltered(filter: LogFilter): boolean {
	return Boolean(filter.outcome || filter.event || filter.repo);
}

function logFilterForm(
	path: string,
	filter: LogFilter,
	{ hidden = {}, repos = null }: { hidden?: Record<string, string>; repos?: string[] | null } = {},
): string {
	const clear = new URLSearchParams(hidden).toString();
	return `<form class="toolbar" method="get" action="${path}">
		${Object.entries(hidden)
			.map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`)
			.join("")}
		<select name="outcome" aria-label="Outcome">${options(OUTCOME_CHOICES, filter.outcome)}</select>
		<select name="event" aria-label="Event">${options(
			[
				{ value: "", label: "Any event" },
				...filter.events.map((event) => ({ value: event, label: event })),
			],
			filter.event,
		)}</select>
		${
			repos
				? `<select name="repo" aria-label="Repository">${options([{ value: "", label: "Any repository" }, ...repos.map((slug) => ({ value: slug, label: slug }))], filter.repo)}</select>`
				: ""
		}
		<button class="btn" type="submit">Filter</button>
		${isFiltered(filter) ? `<a class="btn ghost" href="${path}${clear ? `?${esc(clear)}` : ""}">Clear</a>` : ""}
	</form>`;
}

/** Newest and older pages, keeping whatever the log is narrowed to. */
function pager(path: string, filter: LogFilter, extra: Record<string, string> = {}): string {
	const href = (before: number | null) => {
		const params = new URLSearchParams(extra);
		for (const key of ["outcome", "event", "repo"] as const) {
			if (filter[key]) params.set(key, filter[key]);
		}
		if (before !== null) params.set("before", String(before));
		const query = params.toString();
		return esc(query ? `${path}?${query}` : path);
	};
	if (filter.before === null && filter.nextBefore === null) return "";
	return `<div class="ft"><span>${filter.before === null ? "" : `<a class="btn" href="${href(null)}">Newest</a>`}</span>${filter.nextBefore === null ? '<span class="hint">That is everything.</span>' : `<a class="btn" href="${href(filter.nextBefore)}">Older</a>`}</div>`;
}

const LOG_FOOTNOTE =
	'<p class="hint foot">The log records what kind of event arrived and what became of it, never its contents, and is kept for 30 days.</p>';

// ---------------------------------------------------------------- overview --

export interface OverviewData {
	recent: DeliveryLogEntry[];
	uptimeMs: number;
	notice: Notice | null;
}

function weekSummary(views: RepoView[]): string {
	const week = totals(sumDays(views).slice(-SUMMARY_DAYS));
	if (week.posted + week.skipped + week.failed === 0) {
		return `Nothing has arrived in the last ${SUMMARY_DAYS} days.`;
	}
	const parts = [
		`<b>${num(week.posted)}</b> posted`,
		...(week.failed > 0 ? [`<b class="bad">${num(week.failed)}</b> failed`] : []),
		...(week.skipped > 0 ? [`${num(week.skipped)} skipped by your settings`] : []),
	];
	return `Last ${SUMMARY_DAYS} days: ${parts.join(", ")}.`;
}

function chartCard(days: DayOutcomes[]): string {
	return `<section class="card"><div class="hd"><h2>Deliveries received</h2>${legend(days)}</div><div class="bd">${deliveryChart(days)}</div></section>`;
}

interface Attention {
	view: RepoView;
	badge: string;
	text: string;
	action: string;
}

/** What someone has to do something about, most urgent first, each with that something. */
function attentionList(shell: Shell): Attention[] {
	const go = (view: RepoView, rest: string, label: string) =>
		`<a class="btn sm" href="${repoPath(view.repo, rest)}">${label}</a>`;
	const items: (Attention & { rank: number })[] = [];
	for (const view of shell.repos) {
		const { repo } = view;
		const health = healthOf(view);
		const badge = healthBadge(health);
		if (health === "failing") {
			const trouble = troubleOf(view);
			items.push({
				rank: 0,
				view,
				badge,
				text: `${esc(trouble.why)} ${esc(trouble.fix)}`,
				action: trouble.channel
					? go(view, "?tab=routing", "Choose channel")
					: go(view, "?tab=deliveries&outcome=failed", "See failures"),
			});
		} else if (repo.observedFullName) {
			items.push({
				rank: 1,
				view,
				badge: '<span class="badge warn"><i></i>Renamed?</span>',
				text: `GitHub reports this webhook as <span class="mono">${esc(repo.observedFullName)}</span>.`,
				action: go(view, "", "Review"),
			});
		} else if (health === "waiting") {
			items.push({
				rank: 2,
				view,
				badge,
				text: "GitHub has not sent anything yet. Add the webhook there to connect it.",
				action: go(view, "?tab=webhook", "Finish setup"),
			});
		} else if (health === "paused") {
			items.push({
				rank: 3,
				view,
				badge,
				text: "GitHub keeps sending, and nothing is posted.",
				action: `<form class="inline" method="post" action="${repoPath(repo, "/resume")}">${csrfField(shell.session)}<button class="btn sm" type="submit">${ICON.play}Resume<span class="sr"> ${esc(slugOf(repo))}</span></button></form>`,
			});
		}
	}
	return items.sort((a, b) => a.rank - b.rank);
}

export function overviewPage(shell: Shell, data: OverviewData): string {
	const { repos } = shell;
	const head = `<div class="head"><div id="headline" data-live aria-live="polite"><h1>${esc(headline(repos))}</h1>${repos.length > 0 ? `<div class="sub">${weekSummary(repos)}</div>` : ""}</div><div class="row wrap">${LIVE_PILL}${repos.length > 0 ? addButton(shell) : ""}</div></div>`;
	if (repos.length === 0) {
		return page(
			shell,
			"Overview",
			`${head}<div class="stack">${banner(data.notice)}${emptyRepos(shell)}</div>`,
		);
	}

	const byTracking = new Map(repos.map((view) => [view.repo.trackingId, view.repo]));
	const attention = attentionList(shell);
	const days = sumDays(repos);
	const busiest = [...repos]
		.filter((view) => received(view.days) > 0)
		.sort((a, b) => received(b.days) - received(a.days))
		.slice(0, 6);

	return page(
		shell,
		"Overview",
		`${head}
		<div class="stack">
			${banner(data.notice)}
			<div id="attention" data-live class="live-region">${
				attention.length === 0
					? ""
					: `<section class="card"><div class="hd"><h2>Needs attention</h2></div><ul class="todo">${attention
							.map(
								({ view, badge, text, action }) =>
									`<li><div class="what"><a class="name mono" href="${repoPath(view.repo)}">${esc(slugOf(view.repo))}</a>${badge}<p>${text}</p></div>${action}</li>`,
							)
							.join("")}</ul></section>`
			}</div>
			<div id="chart" data-live class="live-region">${chartCard(days)}</div>
			<div class="grid c2">
				<section class="card"><div class="hd"><h2>Recent deliveries</h2><a class="link" href="${guildPath(shell.guildId, "/activity")}">View all</a></div><div id="recent" data-live>${logTable(data.recent, byTracking, "Nothing has arrived yet. Deliveries appear here as GitHub sends them.")}</div></section>
				<section class="card"><div class="hd"><h2>Busiest repositories</h2><span class="muted">${ACTIVITY_DAYS} days</span></div><div id="busiest" data-live>${
					busiest.length === 0
						? '<div class="empty"><p>Nothing to rank yet.</p></div>'
						: `<table class="table"><tbody>${busiest
								.map(
									(view) =>
										`<tr><td><a class="cell" href="${repoPath(view.repo)}">${tile(view.repo.repo)}<span class="name mono truncate">${esc(slugOf(view.repo))}</span></a></td><td class="tight wide">${sparkline(view.days)}</td><td class="num tight muted">${num(received(view.days))}</td></tr>`,
								)
								.join("")}</tbody></table>`
				}</div></section>
			</div>
			<p class="hint foot">Bot running for ${formatUptime(data.uptimeMs)}. The delivery log is kept for 30 days.</p>
		</div>`,
	);
}

function emptyRepos(shell: Shell): string {
	return `<div class="card empty"><h2>Add your first repository</h2><p>Pick a repository and a channel, then paste a webhook URL and secret into the repository's settings on GitHub. Its activity starts arriving in that channel.</p>${addButton(shell)}</div>`;
}

// ------------------------------------------------------------ repositories --

const STATUS_CHOICES: Choice[] = [
	{ value: "", label: "Any status" },
	...(["ok", "failing", "waiting", "paused"] as const).map((value) => ({
		value,
		label: HEALTH[value].label,
	})),
];

export function reposPage(
	shell: Shell,
	filter: { q: string; status: string },
	notice: Notice | null,
): string {
	const { repos } = shell;
	const needle = filter.q.trim().toLowerCase();
	// Trouble first: it is the reason someone opens this page.
	const rank: Record<RepoHealth, number> = { failing: 0, waiting: 1, paused: 2, ok: 3 };
	const search = (view: RepoView) =>
		`${slugOf(view.repo)} ${channelLabel(view.channel)}`.toLowerCase();
	const ordered = [...repos].sort(
		(a, b) => rank[healthOf(a)] - rank[healthOf(b)] || slugOf(a.repo).localeCompare(slugOf(b.repo)),
	);
	const visible = (view: RepoView) =>
		(!needle || search(view).includes(needle)) &&
		(!filter.status || healthOf(view) === filter.status);
	const shown = ordered.filter(visible).length;

	const rows = ordered
		.map((view) => {
			const { repo } = view;
			const health = healthOf(view);
			return `<tr data-row data-search="${esc(search(view))}" data-status="${health}"${visible(view) ? "" : ' class="hidden"'}>
				<td><a class="cell" href="${repoPath(repo)}">${tile(repo.repo, { off: health === "paused" })}<span class="stack none"><span class="name mono">${esc(slugOf(repo))}</span><span class="muted">${esc(channelLabel(view.channel))}, ${plural(repo.enabledEvents.length, "event")}</span></span></a></td>
				<td class="tight">${healthBadge(health)}</td>
				<td class="tight wide">${sparkline(view.days)}</td>
				<td class="num tight wide">${num(repo.deliveredCount)}</td>
				<td class="num tight wide${repo.failedCount > 0 ? "" : " faint"}">${num(repo.failedCount)}</td>
				<td class="tight muted wide">${when(repo.lastDeliveryAt)}</td>
			</tr>`;
		})
		.join("");

	const table =
		repos.length === 0
			? emptyRepos(shell)
			: `<form class="toolbar" method="get" action="${guildPath(shell.guildId, "/repos")}" data-filter role="search">
				<input type="search" name="q" value="${esc(filter.q)}" placeholder="Find by name or channel" aria-label="Find repositories">
				<select name="status" aria-label="Status">${options(STATUS_CHOICES, filter.status)}</select>
				<button class="btn" type="submit">Filter</button>
			</form>
			<div class="card"><div class="scroll" id="repos" data-live><table class="table"><thead><tr><th>Repository</th><th>Status</th><th class="wide">14 days</th><th class="num wide">Posted</th><th class="num wide">Failed</th><th class="wide">Last message</th></tr></thead><tbody>${rows}</tbody></table></div>
			<div class="empty${shown === 0 ? "" : " hidden"}" data-none><p>No repository matches that filter.</p></div></div>`;

	return page(
		shell,
		"Repositories",
		`${header("Repositories", repos.length === 0 ? "" : `<span data-count>${shown}</span> of ${num(repos.length)} shown`, `${LIVE_PILL}${repos.length > 0 ? addButton(shell) : ""}`)}
		<div class="stack">${banner(notice)}${table}</div>`,
	);
}

// ------------------------------------------------------------ channel pick --

const KIND_LABEL: Record<DirectoryChannel["kind"], string> = {
	text: "#",
	announcement: "📣 ",
	forum: "🗂 ",
	thread: "↳ ",
};

/**
 * A picker when the bot can see the server's channels; otherwise a plain id field,
 * so the form still works while Discord's cache is warming up.
 */
function channelSelect(
	name: string,
	directory: GuildDirectory,
	selected: string | null,
	empty: string | null,
	/** Accessible name, where no visible label belongs to the field. */
	label = "",
): string {
	const named = label ? ` aria-label="${label}"` : "";
	if (!directory.available || directory.channels.length === 0) {
		return `<input class="mono" type="text" name="${name}"${named} value="${esc(selected ?? "")}" inputmode="numeric" pattern="\\d{17,20}" placeholder="Channel ID"${empty === null ? " required" : ""}>`;
	}
	const known = directory.channels.some((channel) => channel.id === selected);
	const entries: Choice[] = [
		...(empty === null ? [] : [{ value: "", label: empty }]),
		// Keep a saved channel that cannot be listed selectable, rather than silently
		// switching the setting to the first option on the next save.
		...(selected && !known
			? [{ value: selected, label: "Current channel (hidden or deleted)" }]
			: []),
		...directory.channels.map((channel) => ({
			value: channel.id,
			label: `${KIND_LABEL[channel.kind]}${channel.name}${channel.canPost ? "" : " (the bot can't post here)"}`,
		})),
	];
	return `<select name="${name}"${named}${empty === null ? " required" : ""}>${options(entries, selected)}</select>`;
}

/** Discord no longer tells a bot the names of channels it cannot view. */
function hiddenChannelsHint(directory: GuildDirectory): string {
	return directory.hasHidden
		? " Missing one? The bot can't see every channel here. Give it <b>View Channel</b> on that channel and it appears in this list."
		: "";
}

// ------------------------------------------------------------- new repo ----

export function newRepoPage(
	shell: Shell,
	directory: GuildDirectory,
	values: { repository: string; channel: string },
	error: string | null,
): string {
	return page(
		shell,
		"Add repository",
		`<div class="crumbs"><a href="${guildPath(shell.guildId, "/repos")}">Repositories</a><span>/</span><span>Add</span></div>
		${header("Add a repository", "Next you get a webhook URL and secret to paste into the repository's settings on GitHub. GitHuBot never signs in there.")}
		<div class="stack">
			${error ? banner({ kind: "bad", text: error }) : ""}
			<form class="card" method="post" action="${guildPath(shell.guildId, "/repos/new")}">
				${csrfField(shell.session)}
				<div class="bd fields">
					<label class="f"><span>Repository</span><input class="mono" type="text" name="repository" value="${esc(values.repository)}" placeholder="owner/repo" pattern="[A-Za-z0-9_.\\-]+/[A-Za-z0-9_.\\-]+" required autofocus autocomplete="off" spellcheck="false"><small>Exactly as it appears in the GitHub URL.</small></label>
					<label class="f"><span>Channel</span>${channelSelect("channel", directory, values.channel || null, null)}<small>Where its messages are posted. Kinds of events can go elsewhere later.${hiddenChannelsHint(directory)}</small></label>
				</div>
				<div class="ft"><span class="hint">Starts with pushes, branches, pull requests, issues and releases switched on.</span><div class="row"><a class="btn" href="${guildPath(shell.guildId, "/repos")}">Cancel</a><button class="btn primary" type="submit">Add repository</button></div></div>
			</form>
		</div>`,
	);
}

// --------------------------------------------------------------- repo page --

export const REPO_TABS = [
	"overview",
	"events",
	"filters",
	"routing",
	"appearance",
	"webhook",
	"deliveries",
] as const;
export type RepoTab = (typeof REPO_TABS)[number];

export function isRepoTab(value: unknown): value is RepoTab {
	return typeof value === "string" && (REPO_TABS as readonly string[]).includes(value);
}

const TAB_LABEL: Record<RepoTab, string> = {
	overview: "Overview",
	events: "Events",
	filters: "Filters",
	routing: "Channels & mentions",
	appearance: "Appearance",
	webhook: "Webhook",
	deliveries: "Deliveries",
};

export interface RepoPageData {
	view: RepoView;
	tab: RepoTab;
	directory: GuildDirectory;
	settings: GuildSettings | null;
	/** What the repository's messages currently look like, after inheritance. */
	effective: { theme: ThemeId; mode: DisplayMode; locale: AppLocale };
	log: DeliveryLogEntry[];
	logFilter: LogFilter;
	webhookUrl: string;
	/** Present only on the response to an explicit reveal, add or rotation. */
	secret: string | null;
	previewHtml: string;
	notice: Notice | null;
}

export function repoPage(shell: Shell, data: RepoPageData): string {
	const { view, tab } = data;
	const { repo } = view;
	const health = healthOf(view);
	const slug = slugOf(repo);

	const tabs = REPO_TABS.map(
		(id) =>
			`<a href="${repoPath(repo, id === "overview" ? "" : `?tab=${id}`)}"${id === tab ? ' aria-current="page"' : ""}>${TAB_LABEL[id]}</a>`,
	).join("");

	const actions = `<form class="inline" method="post" action="${repoPath(repo, repo.paused ? "/resume" : "/pause")}">${csrfField(shell.session)}<button class="btn" type="submit">${repo.paused ? `${ICON.play}Resume` : `${ICON.pause}Pause`}</button></form>
		<a class="btn" href="https://github.com/${esc(slug)}" rel="noreferrer noopener" target="_blank">GitHub${ICON.out_link}<span class="sr"> (opens in a new tab)</span></a>`;

	const content = {
		overview: () => overviewTab(shell, data),
		events: () => eventsTab(shell, repo),
		filters: () => filtersTab(shell, repo),
		routing: () => routingTab(shell, data),
		appearance: () => appearanceTab(shell, data),
		webhook: () => webhookTab(shell, data),
		deliveries: () => deliveriesTab(data),
	}[tab]();

	return page(
		shell,
		slug,
		`<div class="crumbs"><a href="${guildPath(repo.guildId, "/repos")}">Repositories</a><span aria-hidden="true">/</span></div>
		<div class="head">
			<div class="row">${tile(repo.repo, { large: true, off: health === "paused" })}<div class="title"><h1 class="mono">${esc(slug)}</h1><div class="sub" id="status" data-live>${healthBadge(health)}</div></div></div>
			<div class="row wrap">${["overview", "deliveries", "webhook"].includes(tab) ? LIVE_PILL : ""}${actions}</div>
		</div>
		<nav class="tabs" aria-label="Repository">${tabs}</nav>
		<div class="stack">${banner(data.notice)}${content}</div>`,
		// Someone waiting for GitHub's first ping is watching this very page.
		health === "waiting" ? 5 : 20,
	);
}

function troubleBanner(view: RepoView): string {
	if (healthOf(view) !== "failing") return "";
	const { why, fix, raw, channel } = troubleOf(view);
	return `<div class="banner bad">${ICON.alert}<div class="stack tight"><div class="t">Messages aren't reaching Discord</div><p>${esc(why)} ${esc(fix)} Then press <b>Redeliver</b> on GitHub to post what was missed.</p>${raw ? `<div><code>${esc(raw)}</code></div>` : ""}${channel ? `<div><a class="btn sm" href="${repoPath(view.repo, "?tab=routing")}">Choose channel</a></div>` : ""}</div></div>`;
}

/** GitHub named a different repository in a verified delivery; see `observedFullName`. */
function renameBanner(repo: TrackedRepo): string {
	if (!repo.observedFullName) return "";
	return `<div class="banner warn">${ICON.alert}<div class="stack tight"><div class="t">GitHub reports a different repository</div><p>Deliveries arrive as <code>${esc(repo.observedFullName)}</code>, not <code>${esc(slugOf(repo))}</code>. If the repository was renamed or transferred, messages still post normally and only the name here is out of date. If the webhook was added to the wrong repository, delete it there.</p></div></div>`;
}

function sentenceCase(value: string): string {
	return value.charAt(0).toUpperCase() + value.slice(1);
}

function filterCount(repo: TrackedRepo): number {
	const { branchInclude, branchExclude, labels, ignoredActors } = repo.filters;
	return branchInclude.length + branchExclude.length + labels.length + ignoredActors.length;
}

/**
 * The path a delivery takes, drawn as the line it is: GitHub, this bot, the channel.
 * It breaks where the trouble is, and each stop leads to the settings behind it.
 */
function deliveryLine(view: RepoView): string {
	const { repo, channel } = view;
	const health = healthOf(view);
	const heard = received(view.days);
	const filters = filterCount(repo);
	const routes = Object.keys(repo.eventRoutes).length;

	const stops = [
		{
			tab: "webhook" as const,
			node: health === "waiting" ? "idle" : "on",
			next: health === "waiting" ? "idle" : "on",
			name: "GitHub",
			main:
				health === "waiting"
					? "Nothing received yet"
					: `${plural(heard, "delivery", "deliveries")}`,
			note:
				health === "waiting" ? "The webhook is not connected" : `in the last ${ACTIVITY_DAYS} days`,
		},
		{
			tab: "events" as const,
			node: health === "paused" ? "held" : "on",
			next:
				health === "paused"
					? "idle"
					: health === "failing"
						? "cut"
						: health === "waiting"
							? "idle"
							: "on",
			name: "GitHuBot",
			main:
				health === "paused"
					? "Paused"
					: `${repo.enabledEvents.length} of ${EVENT_TYPES.length} events on`,
			note: filters === 0 ? "No filters" : plural(filters, "filter"),
		},
		{
			tab: "routing" as const,
			node: health === "failing" ? "cut" : health === "ok" ? "on" : "idle",
			next: null,
			name: "Discord",
			main: esc(sentenceCase(channelLabel(channel))),
			note:
				health === "failing"
					? "Can't post here"
					: repo.lastSuccessAt
						? `Last message ${when(repo.lastSuccessAt)}`
						: "No message yet",
		},
	];
	const more = routes > 0 ? `, and ${plural(routes, "other route")}` : "";
	return `<section class="card line" id="line" data-live aria-label="Path of a delivery">${stops
		.map(
			(stop) =>
				`<a class="stop" href="${repoPath(repo, `?tab=${stop.tab}`)}"><span class="track" aria-hidden="true"><i class="node ${stop.node}"></i>${stop.next ? `<i class="rail ${stop.next}"></i>` : ""}</span><span class="who">${stop.name}</span><b>${stop.main}${stop.next === null ? more : ""}</b><small>${stop.note}</small></a>`,
		)
		.join("")}</section>`;
}

/** The three things a new repository needs, in the order they happen. */
function setupCard(view: RepoView): string {
	if (healthOf(view) !== "waiting") return "";
	const { repo } = view;
	return `<section class="card setup"><div class="hd"><h2>Finish connecting ${esc(slugOf(repo))}</h2></div><ol>
		<li class="done"><b>Channel chosen</b><span>Messages will go to ${esc(channelLabel(view.channel))}.</span></li>
		<li class="now"><b>Add the webhook on GitHub</b><span>Paste the URL and secret into the repository's settings.</span><a class="btn primary sm" href="${repoPath(repo, "?tab=webhook")}">Show URL and secret</a></li>
		<li><b>First delivery</b><span>GitHub says hello as soon as the webhook is saved. This page updates by itself.</span></li>
	</ol></section>`;
}

const EVENT_CHOICES: Choice[] = EVENT_TYPES.map((event) => ({ value: event, label: event }));

function overviewTab(shell: Shell, data: RepoPageData): string {
	const { view } = data;
	const { repo } = view;
	const inherited = !repo.theme && !repo.displayMode && !repo.locale;

	return `<div id="state" data-live class="live-region">${troubleBanner(view)}${renameBanner(repo)}${setupCard(view)}</div>
	${deliveryLine(view)}
	<div id="chart" data-live class="live-region">${received(view.days) === 0 ? "" : chartCard(view.days)}</div>
	<div class="grid c2">
		<section class="card"><div class="hd"><h2>Recent deliveries</h2><a class="link" href="${repoPath(repo, "?tab=deliveries")}">View all</a></div><div id="recent" data-live>${logTable(data.log.slice(0, 8), null, "Nothing has arrived yet. Add the webhook on GitHub and its ping shows up here.")}</div></section>
		<div class="stack">
			<form class="card" method="post" action="${repoPath(repo, "/test")}">
				${csrfField(shell.session)}
				<div class="hd"><h2>Send a test message</h2></div>
				<div class="bd stack tight"><label class="f"><span class="sr">Event</span><select name="event">${options(EVENT_CHOICES, repo.enabledEvents[0] ?? "push")}</select></label><span class="hint">Posts a sample, marked as a test, to the channel that event goes to.</span></div>
				<div class="ft"><span></span><button class="btn primary" type="submit">${ICON.send}Send test</button></div>
			</form>
			<section class="card" id="facts" data-live><div class="hd"><h2>Since it was added</h2><span class="muted">${when(repo.createdAt)}</span></div><dl class="facts bd">
				<div><dt>Messages posted</dt><dd>${num(repo.deliveredCount)}</dd></div>
				<div><dt>Failed</dt><dd${repo.failedCount > 0 ? ' class="bad"' : ""}>${num(repo.failedCount)}</dd></div>
				<div><dt>Pings</dt><dd>${Object.keys(repo.mentionRules).length === 0 ? "None" : plural(Object.keys(repo.mentionRules).length, "role rule")}</dd></div>
				<div><dt>Look</dt><dd><a class="link" href="${repoPath(repo, "?tab=appearance")}">${esc(THEME_LABEL[data.effective.theme])}, ${esc(data.effective.mode)}</a>${inherited ? ' <span class="muted">(server default)</span>' : ""}</dd></div>
			</dl></section>
		</div>
	</div>`;
}

function eventsTab(shell: Shell, repo: TrackedRepo): string {
	const enabled = new Set<string>(repo.enabledEvents);
	const groups = EVENT_CATEGORIES.map((category) => {
		const events = eventsInCategory(category.id);
		const on = events.filter((event) => enabled.has(event)).length;
		return `<section class="card group" data-group>
			<div class="hd"><h2><span class="dotc ${category.id}"></span>${esc(categoryLabel("en", category.id))} <span class="muted"><span data-group-count>${on}</span> of ${events.length}</span></h2><span class="row script" hidden><button class="btn ghost sm" type="button" data-set="all">All<span class="sr"> in ${esc(categoryLabel("en", category.id))}</span></button><button class="btn ghost sm" type="button" data-set="none">None<span class="sr"> in ${esc(categoryLabel("en", category.id))}</span></button></span></div>
			<div class="bd checks">${events.map((event) => eventCheck(event, enabled.has(event))).join("")}</div>
		</section>`;
	}).join("");

	const preset = (id: keyof typeof PRESETS & string, label: string) =>
		`<button class="btn sm" type="submit" name="preset" value="${id}" data-events="${(PRESETS[id] ?? []).join(",")}">${label}</button>`;
	return `<form class="stack" method="post" action="${repoPath(repo, "/events")}" data-guard>
		${csrfField(shell.session)}
		<p class="muted">An event that is off is received and ignored. GitHub only sends the events selected on the webhook itself, and "Send me everything" there covers all of these.</p>
		<div class="toolbar"><input type="search" placeholder="Find an event" aria-label="Find an event" data-find hidden><div class="row wrap"><span class="muted">Start from</span>${preset("minimal", "Minimal")}${preset("standard", "Standard")}${preset("everything", "Everything")}</div></div>
		${groups}
		<div class="empty hidden" data-find-none><p>No event matches that.</p></div>
		${saveBar("Save events", `<span><b data-total>${repo.enabledEvents.length}</b> of ${EVENT_TYPES.length} events on</span>`)}
	</form>`;
}

/** Stays in view on long forms, and says so when there is something to save. */
function saveBar(label: string, info = "<span></span>"): string {
	return `<div class="savebar">${info}<span class="grow"></span>${UNSAVED}<button class="btn primary" type="submit">${label}</button></div>`;
}

function eventCheck(event: EventType, checked: boolean): string {
	return `<label class="check"><input type="checkbox" name="events" value="${event}"${checked ? " checked" : ""}><span><b>${esc(eventLabel("en", event))}</b><small>${esc(eventDescription("en", event))}</small></span></label>`;
}

/** Shown by the script while a form differs from what is saved. */
const UNSAVED = '<span class="unsaved" role="status"><span>Unsaved changes</span></span>';

function filtersTab(shell: Shell, repo: TrackedRepo): string {
	const field = (name: string, label: string, hint: string, placeholder: string, value: string[]) =>
		`<label class="f"><span>${label}</span><input class="mono" type="text" name="${name}" value="${esc(value.join(", "))}" placeholder="${esc(placeholder)}" maxlength="600" autocomplete="off" spellcheck="false"><small>${hint}</small></label>`;
	return `<form class="card" method="post" action="${repoPath(repo, "/filters")}" data-guard>
		${csrfField(shell.session)}
		<div class="hd"><h2>Filters</h2><span class="muted">Comma-separated. <code>*</code> matches any run of characters, <code>?</code> one.</span></div>
		<div class="bd fields">
			${field("branchInclude", "Only these branches", "Leave empty to let every branch through.", "main, release/*", repo.filters.branchInclude)}
			${field("branchExclude", "Never these branches", "Wins over the list above.", "dependabot/*, *-wip", repo.filters.branchExclude)}
			${field("labels", "Only these labels", "Applies to issues and pull requests only; pushes and releases are unaffected.", "bug, security", repo.filters.labels)}
			${field("ignoredActors", "Ignore these authors", "GitHub logins. The word <code>bot</code> matches every bot account.", "bot, renovate*", repo.filters.ignoredActors)}
		</div>
		<div class="ft"><span class="hint">Up to 25 entries per field. What a filter drops is still listed under Deliveries.</span>${UNSAVED}<button class="btn primary" type="submit">Save filters</button></div>
	</form>`;
}

function routingTab(shell: Shell, data: RepoPageData): string {
	const { repo } = data.view;
	const roleOptions = (selected: string | undefined) => {
		const known = data.directory.roles.some((role) => role.id === selected);
		return options(
			[
				{ value: "", label: "No ping" },
				...(selected && !known ? [{ value: selected, label: "Current role (deleted)" }] : []),
				...data.directory.roles.map((role) => ({ value: role.id, label: `@${role.name}` })),
			],
			selected,
		);
	};

	const rows = EVENT_CATEGORIES.map((category) => {
		const role = repo.mentionRules[category.id]?.[0];
		const label = esc(categoryLabel("en", category.id));
		return `<tr>
			<th scope="row"><span class="dotc ${category.id}"></span>${label}</th>
			<td>${channelSelect(`route.${category.id}`, data.directory, repo.eventRoutes[category.id] ?? null, "Default channel", `Channel for ${label}`)}</td>
			<td>${
				data.directory.available
					? `<select name="mention.${category.id}" aria-label="Role to ping for ${label}">${roleOptions(role)}</select>`
					: `<input class="mono" type="text" name="mention.${category.id}" aria-label="Role to ping for ${label}" value="${esc(role ?? "")}" inputmode="numeric" pattern="\\d{17,20}" placeholder="Role ID">`
			}</td>
		</tr>`;
	}).join("");

	// Rules keyed by a single event type come from older versions or direct edits;
	// they keep working, so say so rather than hide them.
	const categoryIds = new Set<string>(EVENT_CATEGORIES.map((category) => category.id));
	const extra = [...Object.keys(repo.eventRoutes), ...Object.keys(repo.mentionRules)].filter(
		(key) => !categoryIds.has(key),
	);

	return `${data.view.channel.problem ? troubleBanner(data.view) : ""}<form class="card" method="post" action="${repoPath(repo, "/channel")}">
		${csrfField(shell.session)}
		<div class="hd"><h2>Default channel</h2></div>
		<div class="bd"><label class="f"><span class="sr">Default channel</span>${channelSelect("channel", data.directory, repo.channelId, null)}<small>Everything posts here unless a row below says otherwise. Forum and media channels get one post per event.${hiddenChannelsHint(data.directory)}</small></label></div>
		<div class="ft"><span></span><button class="btn primary" type="submit">Save channel</button></div>
	</form>
	<form class="card" method="post" action="${repoPath(repo, "/routing")}" data-guard>
		${csrfField(shell.session)}
		<div class="hd"><h2>By kind of event</h2></div>
		<table class="table routes"><thead><tr><th>Kind</th><th>Post to</th><th>Ping</th></tr></thead><tbody>${rows}</tbody></table>
		<div class="ft"><span class="hint">${extra.length > 0 ? `${plural(new Set(extra).size, "per-event rule")} set elsewhere (${esc([...new Set(extra)].join(", "))}) stay as they are. ` : ""}Only a role chosen here is ever pinged; message text can't mention anyone.</span>${UNSAVED}<button class="btn primary" type="submit">Save routing</button></div>
	</form>`;
}

const THEME_LABEL: Record<ThemeId, string> = {
	default: "Classic",
	github: "GitHub",
	neon: "Neon",
	catppuccin: "Catppuccin",
	nord: "Nord",
	accessible: "Accessible (colour-blind safe)",
	mono: "Monochrome",
	language: "By language",
};

const LOCALE_LABEL: Record<AppLocale, string> = { en: "English", es: "Español" };

function styleFields(
	inherit: string,
	current: { theme: string | null; mode: string | null; locale: string | null },
): string {
	return `<label class="f"><span>Theme</span><select name="theme">${options(
		[
			{ value: "", label: inherit },
			...THEME_IDS.map((value) => ({ value, label: THEME_LABEL[value] })),
		],
		current.theme,
	)}</select><small>The accent colour each kind of event gets.</small></label>
	<label class="f"><span>Density</span><select name="mode">${options(
		[
			{ value: "", label: inherit },
			...DISPLAY_MODES.map((value) => ({
				value,
				label: value === "detailed" ? "Detailed" : "Compact",
			})),
		],
		current.mode,
	)}</select><small>Compact drops the body and secondary fields.</small></label>
	<label class="f"><span>Language</span><select name="locale">${options(
		[
			{ value: "", label: inherit },
			...SUPPORTED_LOCALES.map((value) => ({ value, label: LOCALE_LABEL[value] })),
		],
		current.locale,
	)}</select><small>The language messages are written in.</small></label>`;
}

function previewCard(html: string): string {
	return `<div class="card"><div class="hd"><h2>Preview</h2><span class="muted">sample events, drawn as Discord shows them</span></div><div class="bd" id="preview">${html}</div></div>`;
}

function appearanceTab(shell: Shell, data: RepoPageData): string {
	const { repo } = data.view;
	return `<div class="grid even">
		<form class="card" method="post" action="${repoPath(repo, "/style")}" data-preview="${guildPath(repo.guildId, "/preview")}" data-guard>
			${csrfField(shell.session)}
			<input type="hidden" name="repo" value="${esc(slugOf(repo))}">
			<div class="hd"><h2>Appearance</h2></div>
			<div class="bd stack">${styleFields("Use the server default", { theme: repo.theme, mode: repo.displayMode, locale: repo.locale })}</div>
			<div class="ft"><a class="link" href="${guildPath(repo.guildId, "/settings")}">Server defaults</a>${UNSAVED}<button class="btn primary" type="submit">Save appearance</button></div>
		</form>
		${previewCard(data.previewHtml)}
	</div>`;
}

function webhookTab(shell: Shell, data: RepoPageData): string {
	const { repo } = data.view;
	const slug = slugOf(repo);
	const secret = data.secret
		? `<div class="banner info">${ICON.info}<div class="stack tight grow"><div class="t">Webhook secret</div><div class="copy"><input class="mono" aria-label="Webhook secret" id="secret" type="password" value="${esc(data.secret)}" readonly autocomplete="off"><button class="btn" type="button" data-reveal="secret">Show</button><button class="btn" type="button" data-copy="secret">Copy</button></div><div class="hint">Shown for this page view only. Paste it into the webhook's <b>Secret</b> field on GitHub.</div></div></div>`
		: "";

	const waiting = healthOf(data.view) === "waiting";
	const link = waiting
		? `<div class="banner info wait">${ICON.clock}<div><b>Waiting for GitHub.</b> This page updates by itself once the webhook is saved there.</div></div>`
		: `<div class="banner ok">${ICON.check}<div><b>Connected.</b> GitHub is sending to this webhook.</div></div>`;

	return `${secret}
	<div class="grid c2">
		<div class="card">
			<div class="hd"><h2>Connect on GitHub</h2><a class="btn sm" href="https://github.com/${esc(slug)}/settings/hooks" rel="noreferrer noopener" target="_blank">Webhook settings${ICON.out_link}<span class="sr"> (opens in a new tab)</span></a></div>
			<div class="bd stack">
				<div id="link" data-live aria-live="polite">${link}</div>
				<label class="f"><span>Payload URL</span><span class="copy"><input class="mono" id="payload" type="text" value="${esc(data.webhookUrl)}" readonly><button class="btn" type="button" data-copy="payload">Copy</button></span></label>
				<ol class="steps muted">
					<li>On the repository, open <b>Settings → Webhooks → Add webhook</b>.</li>
					<li>Paste the payload URL. Either content type works; <code>application/json</code> is the tidier one.</li>
					<li>Paste the secret. Reveal it below if you no longer have it.</li>
					<li>Choose <b>Send me everything</b>, or pick individual events to match the Events tab.</li>
					<li>Save. GitHub sends a ping straight away, and the note above turns green.</li>
				</ol>
			</div>
			<div class="ft">
				<span class="hint">${repo.encryptedPreviousSecret ? "A rotation is in progress: the previous secret still works until GitHub first uses the new one." : "The secret is stored encrypted and never leaves this server except on this page."}</span>
				<div class="row wrap">
					<form class="inline" method="post" action="${repoPath(repo, "/secret/reveal")}">${csrfField(shell.session)}<button class="btn" type="submit">Reveal secret</button></form>
					<form class="inline" method="post" action="${repoPath(repo, "/secret/rotate")}" data-confirm="Generate a new secret? The current one keeps working until GitHub first uses the new one.">${csrfField(shell.session)}<button class="btn" type="submit">Rotate secret</button></form>
				</div>
			</div>
		</div>
		<div class="stack">
			<div class="card"><div class="hd"><h2>Details</h2></div><div class="bd stack tight">
				<div class="row between"><span class="muted">Tracking ID</span><span class="mono">${esc(repo.trackingId.slice(0, 8))}…</span></div>
				<div class="row between"><span class="muted">Added</span><span>${when(repo.createdAt)}</span></div>
				<div class="row between"><span class="muted">Last delivery</span><span>${when(repo.lastDeliveryAt)}</span></div>
				<div class="row between"><span class="muted">Last error</span><span>${when(repo.lastErrorAt)}</span></div>
			</div></div>
			<form class="card" method="post" action="${repoPath(repo, "/remove")}" data-confirm="Stop tracking ${esc(slug)}? Its settings and delivery log are deleted. This cannot be undone.">
				${csrfField(shell.session)}
				<div class="hd"><h2 class="bad">Stop tracking</h2></div>
				<div class="bd stack tight"><span>Deletes this repository's settings, secret and delivery log from GitHuBot at once. The webhook on GitHub is yours to delete; until then its deliveries are answered with 404.</span><label class="check"><input type="checkbox" name="confirm" value="yes" required><span><b>I understand this cannot be undone</b></span></label></div>
				<div class="ft"><span></span><button class="btn danger" type="submit">Remove ${esc(slug)}</button></div>
			</form>
		</div>
	</div>`;
}

function deliveriesTab(data: RepoPageData): string {
	const { repo } = data.view;
	const filter = data.logFilter;
	const tab = { tab: "deliveries" };
	return `${logFilterForm(repoPath(repo), filter, { hidden: tab })}
	<div class="card"><div id="log" data-live>${logTable(data.log, null, isFiltered(filter) ? "No delivery like that in the last 30 days." : "Nothing has arrived yet.")}</div>${pager(repoPath(repo), filter, tab)}</div>
	${LOG_FOOTNOTE}`;
}

// ---------------------------------------------------------------- activity --

export function activityPage(
	shell: Shell,
	data: { rows: DeliveryLogEntry[]; filter: LogFilter },
): string {
	const repos = shell.repos.map((view) => view.repo);
	const byTracking = new Map(repos.map((repo) => [repo.trackingId, repo]));
	const path = guildPath(shell.guildId, "/activity");
	return page(
		shell,
		"Deliveries",
		`${header("Deliveries", "Everything GitHub sent to this server's repositories, newest first", LIVE_PILL)}
		<div class="stack">
			${logFilterForm(path, data.filter, { repos: repos.map(slugOf).sort() })}
			<div class="card"><div id="log" data-live>${logTable(data.rows, byTracking, isFiltered(data.filter) ? "No delivery like that in the last 30 days." : "Nothing has arrived yet. Deliveries appear here as GitHub sends them.")}</div>${pager(path, data.filter)}</div>
			${LOG_FOOTNOTE}
		</div>`,
	);
}

// ----------------------------------------------------------------- history --

/** Rows per page of the change history. */
export const HISTORY_PAGE_SIZE = 50;

const AUDIT_LABEL: Record<string, string> = {
	"repo.added": "Added the repository",
	"repo.removed": "Removed the repository",
	"repo.paused": "Paused deliveries",
	"repo.resumed": "Resumed deliveries",
	"repo.events": "Changed which events are posted",
	"repo.filters": "Changed filters",
	"repo.channel": "Changed the default channel",
	"repo.routing": "Changed channel routing",
	"repo.mentions": "Changed role mentions",
	"repo.appearance": "Changed appearance",
	"repo.test": "Sent a test message",
	"secret.revealed": "Revealed the webhook secret",
	"secret.rotated": "Rotated the webhook secret",
	"server.appearance": "Changed the server's default appearance",
	"server.language": "Changed the server's language",
	"server.alerts": "Changed failure alerts",
};

export function historyPage(
	shell: Shell,
	data: { rows: AuditEntry[]; before: number | null; nextBefore: number | null },
): string {
	const bySlug = new Map(shell.repos.map(({ repo }) => [slugOf(repo).toLowerCase(), repo]));
	const body = data.rows
		.map((row) => {
			const repo = row.target ? bySlug.get(row.target.toLowerCase()) : undefined;
			const target = !row.target
				? '<span class="muted">Whole server</span>'
				: repo
					? `<a class="link mono" href="${repoPath(repo)}">${esc(row.target)}</a>`
					: `<span class="mono">${esc(row.target)}</span>`;
			return `<tr>
				<td class="ev"><b>${esc(AUDIT_LABEL[row.action] ?? row.action)}</b>${row.detail ? `<small>${esc(row.detail)}</small>` : ""}</td>
				<td class="rp">${target}</td>
				<td class="oc tight">${esc(row.username ?? row.userId)} <span class="muted">${row.source === "command" ? "with /repo" : "in the dashboard"}</span></td>
				<td class="wh tight muted">${when(row.createdAt)}</td>
			</tr>`;
		})
		.join("");
	const table =
		data.rows.length === 0
			? '<div class="empty"><p>No changes recorded yet. Changes made here or with <code>/repo</code> appear as they happen.</p></div>'
			: `<table class="table log multi"><thead><tr><th>Change</th><th>Repository</th><th>By</th><th>When</th></tr></thead><tbody>${body}</tbody></table>`;
	return page(
		shell,
		"History",
		`${header("History", "Who changed what in this server, newest first")}
		<div class="stack">
			<div class="card">${table}${pager(guildPath(shell.guildId, "/history"), { ...NO_LOG_FILTER, before: data.before, nextBefore: data.nextBefore })}</div>
			<p class="hint foot">Records the person, the change and the repository, never a secret or a setting's contents, and is kept for 90 days.</p>
		</div>`,
	);
}

// ---------------------------------------------------------------- settings --

export function settingsPage(
	shell: Shell,
	data: {
		settings: GuildSettings | null;
		directory: GuildDirectory;
		previewHtml: string;
		notice: Notice | null;
	},
): string {
	const settings = data.settings;
	return page(
		shell,
		"Settings",
		`${header("Server settings", "Defaults for every repository in this server. A repository can override its look.")}
		<div class="stack">
			${banner(data.notice)}
			<div class="grid even">
				<div class="stack">
					<form class="card" method="post" action="${guildPath(shell.guildId, "/settings/style")}" data-preview="${guildPath(shell.guildId, "/preview")}" data-guard>
						${csrfField(shell.session)}
						<div class="hd"><h2>Default appearance</h2></div>
						<div class="bd stack">${styleFields("Use the bot's default", { theme: settings?.defaultTheme ?? null, mode: settings?.defaultDisplayMode ?? null, locale: settings?.locale ?? null })}</div>
						<div class="ft"><span class="hint">Language also sets the language of <code>/repo</code> replies.</span>${UNSAVED}<button class="btn primary" type="submit">Save defaults</button></div>
					</form>
					<form class="card" method="post" action="${guildPath(shell.guildId, "/settings/alerts")}">
						${csrfField(shell.session)}
						<div class="hd"><h2>Failure alerts</h2></div>
						<div class="bd"><label class="f"><span class="sr">Alert channel</span>${channelSelect("channel", data.directory, settings?.alertChannelId ?? null, "Off")}<small>Posts once when a repository's messages stop arriving, and once when they recover. Never per event, and it pings nobody.${hiddenChannelsHint(data.directory)}</small></label></div>
						<div class="ft"><span></span><button class="btn primary" type="submit">Save alerts</button></div>
					</form>
					<form class="card" method="post" action="/dashboard/logout/all">
						${csrfField(shell.session)}
						<div class="hd"><h2>Your sign-in</h2></div>
						<div class="bd"><p class="muted">Signed in as <b>${esc(shell.session.username)}</b>. Signing out everywhere ends this sign-in and every other one of yours, on any browser or device, at once.</p></div>
						<div class="ft"><span class="hint">Use it if you signed in on a computer that is not yours.</span><button class="btn" type="submit">Sign out everywhere</button></div>
					</form>
				</div>
				${previewCard(data.previewHtml)}
			</div>
		</div>`,
	);
}

// -------------------------------------------------------------- standalone --

function centered(title: string, inner: string, theme: ThemeChoice): string {
	return document_(title, `<main class="center"><div class="card">${inner}</div></main>`, theme);
}

/**
 * The first thing anyone sees, so it shows the product: what a delivery looks like
 * once it lands. `privateInstance`: the operator locked this bot to one account.
 */
export function signInPage(options: {
	theme: ThemeChoice;
	previewHtml: string;
	privateInstance: boolean;
	notice: Notice | null;
}): string {
	return document_(
		"Sign in · GitHuBot",
		`<main class="door">
			<section class="pitch">
				<div class="brand">${ICON.mark(26)}<span class="word">GitHuBot</span></div>
				<h1>Your repositories, posting in your Discord server.</h1>
				<p>Choose which events are posted, where they go and how they look, and see what became of every one.</p>
				${banner(options.notice)}
				<a class="btn primary big" href="/dashboard/login">Continue with Discord</a>
				${
					options.privateInstance
						? '<p class="hint">This is a private instance: only its owner can sign in. GitHuBot is open source, so you can <a class="link" href="https://github.com/MatiDeZeta/GitHuBot" rel="noreferrer">run your own</a>.</p>'
						: '<p class="hint">Only servers where you have <b>Manage Server</b> are shown. GitHuBot asks Discord for your name and server list, nothing else.</p>'
				}
			</section>
			<section class="sample" aria-label="Sample messages">${options.previewHtml}</section>
		</main>`,
		options.theme,
	);
}

export function noServersPage(session: DashboardSession, theme: ThemeChoice): string {
	return centered(
		"No servers · GitHuBot",
		`${ICON.mark(32)}<h1>No servers to manage</h1><p>You are signed in as <b>${esc(session.username)}</b>, but you do not have <b>Manage Server</b> on any server GitHuBot is in.</p>
		<form method="post" action="/dashboard/logout">${csrfField(session)}<button class="btn" type="submit">Sign out</button></form>`,
		theme,
	);
}

export function notConfiguredPage(missing: string[]): string {
	return centered(
		"Dashboard is off · GitHuBot",
		`<span class="warn">${svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/>', 32)}</span><h1>Dashboard is off</h1><p>The bot is running normally. The dashboard is optional and stays disabled until it is configured.</p>
		<pre>${missing.map((key) => `${esc(key)}=…`).join("\n")}</pre>
		<p class="hint">Add <code>&lt;DASHBOARD_BASE_URL&gt;/dashboard/auth/callback</code> as a redirect URI in the Discord Developer Portal, then restart.</p>`,
		"system",
	);
}

export function errorPage(status: number, message: string, theme: ThemeChoice = "system"): string {
	return centered(
		`${status} · GitHuBot`,
		`<div class="mono muted">${status}</div><h1>${esc(message)}</h1><a class="btn" href="/dashboard">Back to the dashboard</a>`,
		theme,
	);
}
