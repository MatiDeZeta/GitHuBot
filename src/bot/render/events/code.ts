import type {
	CommitCommentPayload,
	CreateDeletePayload,
	PushPayload,
} from "../../../github/payloads.js";
import { type I18nText, tx } from "../../../i18n/index.js";
import type { EventTemplate } from "../template.js";
import {
	actorBits,
	code,
	links,
	quote,
	repoBits,
	repositoryLink,
	shortRef,
	titleText,
} from "./common.js";

const MAX_COMMIT_LINES = 8;
/** A long repository name makes for long links, so eight commits may not fit as text. */
const MAX_COMMIT_CHARS = 1300;
/** Folded away under the first ones; the compare button covers anything longer. */
const MAX_FOLDED_COMMITS = 25;

export function formatPush(payload: PushPayload): EventTemplate | null {
	const commits = payload.commits ?? [];
	// Branch/tag creation and deletion arrive separately as `create`/`delete`.
	if (commits.length === 0) return null;

	const bits = repoBits(payload.repository);
	const branch = shortRef(payload.ref);

	// Commit messages and author names are free text from whoever wrote the commit —
	// possibly an outside contributor — so they get the same escaping as titles.
	const line = (commit: (typeof commits)[number]): string => {
		const sha = commit.id.slice(0, 7);
		const message = titleText(commit.message.split(/\r?\n/)[0] ?? "", 90);
		const author = commit.author?.username ?? commit.author?.name;
		const suffix = author ? ` — ${titleText(author, 60)}` : "";
		return `[\`${sha}\`](${commit.url}) ${message}${suffix}`;
	};
	const lines = commits.slice(0, MAX_COMMIT_LINES + MAX_FOLDED_COMMITS).map(line);
	const shown = fittingLines(lines);
	const hidden = commits.length - shown;
	const folded: I18nText[] = lines.slice(shown, shown + MAX_FOLDED_COMMITS);
	if (hidden > folded.length) {
		folded.push(tx("common.andMore", { count: hidden - folded.length }));
	}

	return {
		accent: "push",
		icon: payload.forced ? "alert" : "push",
		title: tx(payload.forced ? "title.push.forced" : "title.push", { branch: code(branch) }),
		subtitle: tx(commits.length === 1 ? "count.commits.one" : "count.commits.other", {
			count: commits.length,
		}),
		repo: bits.repo,
		repoUrl: bits.repoUrl,
		language: bits.language,
		actor: actorBits(payload.sender),
		body: lines.slice(0, shown),
		more:
			hidden > 0
				? {
						label: tx(hidden === 1 ? "more.commits.one" : "more.commits.other", { count: hidden }),
						body: folded,
						standIn: tx("common.andMore", { count: hidden }),
					}
				: undefined,
		links: links(
			{ label: tx("link.compare"), url: payload.compare },
			{ label: tx("link.branch"), url: `${bits.repoUrl}/tree/${encodeURIComponent(branch)}` },
			repositoryLink(bits),
		),
		timestamp: new Date(),
		importance: "normal",
	};
}

/** How many commits to show before folding: whole lines only, and always at least one. */
function fittingLines(lines: string[]): number {
	let used = 0;
	let count = 0;
	for (const line of lines.slice(0, MAX_COMMIT_LINES)) {
		used += line.length + 1;
		if (count > 0 && used > MAX_COMMIT_CHARS) break;
		count++;
	}
	return count;
}

export function formatCreate(payload: CreateDeletePayload): EventTemplate | null {
	const bits = repoBits(payload.repository);
	const ref = shortRef(payload.ref);
	const isTag = payload.ref_type === "tag";
	const title =
		payload.ref_type === "branch"
			? tx("title.create.branch")
			: isTag
				? tx("title.create.tag")
				: tx("title.create.other", { refType: payload.ref_type });

	return {
		accent: isTag ? "tagRef" : "branch",
		icon: isTag ? "tagRef" : "branch",
		title,
		subtitle: code(ref),
		repo: bits.repo,
		repoUrl: bits.repoUrl,
		language: bits.language,
		actor: actorBits(payload.sender),
		links: links(
			{
				label: tx(isTag ? "field.tag" : "link.branch"),
				url: `${bits.repoUrl}/tree/${encodeURIComponent(ref)}`,
			},
			repositoryLink(bits),
		),
		timestamp: new Date(),
		importance: "low",
	};
}

export function formatDelete(payload: CreateDeletePayload): EventTemplate | null {
	const bits = repoBits(payload.repository);
	const ref = shortRef(payload.ref);
	const isTag = payload.ref_type === "tag";
	const title =
		payload.ref_type === "branch"
			? tx("title.delete.branch")
			: isTag
				? tx("title.delete.tag")
				: tx("title.delete.other", { refType: payload.ref_type });

	return {
		accent: "delete",
		icon: "trash",
		title,
		subtitle: code(ref),
		repo: bits.repo,
		repoUrl: bits.repoUrl,
		language: bits.language,
		actor: actorBits(payload.sender),
		links: links(repositoryLink(bits)),
		timestamp: new Date(),
		importance: "low",
	};
}

export function formatCommitComment(payload: CommitCommentPayload): EventTemplate | null {
	if (payload.action !== "created") return null;
	const bits = repoBits(payload.repository);
	const sha = payload.comment.commit_id?.slice(0, 7);

	return {
		accent: "comment",
		icon: "comment",
		title: tx("title.commitComment"),
		subtitle: sha ? code(sha) : undefined,
		repo: bits.repo,
		repoUrl: bits.repoUrl,
		language: bits.language,
		actor: actorBits(payload.comment.user ?? payload.sender),
		body: quote(payload.comment.body),
		fields: payload.comment.path
			? [{ label: tx("field.path"), value: code(titleText(payload.comment.path, 120)) }]
			: undefined,
		links: links(
			{ label: tx("link.comment"), url: payload.comment.html_url },
			repositoryLink(bits),
		),
		timestamp: new Date(),
		importance: "low",
	};
}
