import type { DayOutcomes, TrackedRepo } from "../db/types.js";
import type { ChannelStatus } from "./directory.js";

/** Days drawn in the charts, and as long as the delivery log is kept. */
export const ACTIVITY_DAYS = 30;
/** Days the headline numbers look back over. */
export const SUMMARY_DAYS = 7;

const DAY_MS = 86_400_000;

/** A tracked repository with everything the pages need to say how it is doing. */
export interface RepoView {
	repo: TrackedRepo;
	channel: ChannelStatus;
	/** One entry per UTC day, oldest first. */
	days: DayOutcomes[];
}

export type RepoHealth = "ok" | "waiting" | "failing" | "paused";

export function slugOf(repo: Pick<TrackedRepo, "owner" | "repo">): string {
	return `${repo.owner}/${repo.repo}`;
}

/** Everything GitHub sent that was about the repository; the setup ping is not. */
export function received(days: DayOutcomes[]): number {
	const { posted, skipped, failed } = totals(days);
	return posted + skipped + failed;
}

/**
 * Whether GitHub has ever delivered. `lastDeliveryAt` alone cannot tell, because a
 * test message sets it too; the log cannot either once it has forgotten the early
 * days. So the log decides while it still covers the repository's whole life.
 */
function heardFromGitHub(view: RepoView, now: number): boolean {
	if (received(view.days) > 0 || view.days.some((day) => day.ping > 0)) return true;
	const covered = now - view.repo.createdAt.getTime() < (ACTIVITY_DAYS - 1) * DAY_MS;
	return !covered && view.repo.lastDeliveryAt !== null;
}

export function healthOf(view: RepoView, now = Date.now()): RepoHealth {
	const { repo, channel } = view;
	if (repo.paused) return "paused";
	// Known trouble with the channel counts before a delivery has to fail on it.
	if (channel.problem !== null) return "failing";
	const lastAttemptFailed =
		repo.lastErrorAt !== null &&
		(repo.lastSuccessAt === null || repo.lastErrorAt.getTime() > repo.lastSuccessAt.getTime());
	if (lastAttemptFailed) return "failing";
	return heardFromGitHub(view, now) ? "ok" : "waiting";
}

/** Plain text, never an id: a private channel is not named to someone who cannot see it. */
export function channelLabel(channel: ChannelStatus): string {
	if (channel.name !== null) return `#${channel.name}`;
	if (channel.problem === "deleted") return "a deleted channel";
	if (channel.problem === "hidden") return "a channel the bot can't see";
	return "a private channel";
}

/** What Discord's error means here, or null when it is not one people run into. */
export function explainError(error: string | null): string | null {
	if (!error) return null;
	if (/missing access/i.test(error)) return "The bot can't see the channel.";
	if (/missing permissions/i.test(error)) return "The bot isn't allowed to post in the channel.";
	if (/unknown channel/i.test(error)) return "The channel no longer exists.";
	if (/^channel \d+ is unsupported/i.test(error))
		return "The bot can't post in that kind of channel.";
	if (/^channel \d+ is /i.test(error)) return "The channel is gone, or the bot can't see it.";
	if (/service unavailable|bad gateway|gateway timeout|fetch failed|aborted/i.test(error)) {
		return "Discord did not answer.";
	}
	return null;
}

export interface Trouble {
	/** One sentence naming the cause. */
	why: string;
	/** What to do about it. */
	fix: string;
	/** Discord's own words, only when there is no better explanation. */
	raw: string | null;
	/** Whether choosing another channel would help. */
	channel: boolean;
}

/** Why a failing repository's messages do not arrive, in terms of what to change. */
export function troubleOf(view: RepoView): Trouble {
	const { channel, repo } = view;
	const elsewhere = "or choose another channel";
	switch (channel.problem) {
		case "deleted":
			return {
				why: "The channel this repository posts to no longer exists.",
				fix: "Choose another channel.",
				raw: null,
				channel: true,
			};
		case "hidden":
			return {
				why: "The bot can't see the channel this repository posts to.",
				fix: `Give it View Channel and Send Messages there, ${elsewhere}.`,
				raw: null,
				channel: true,
			};
		case "read-only":
			return {
				why: `The bot can see ${channelLabel(channel)}, but isn't allowed to post there.`,
				fix: `Give it Send Messages in that channel, ${elsewhere}.`,
				raw: null,
				channel: true,
			};
		default: {
			const known = explainError(repo.lastError);
			return {
				why: known ?? "Discord refused the last message.",
				fix: `Check that the bot has View Channel and Send Messages in ${channelLabel(channel)}, ${elsewhere}.`,
				raw: known ? null : repo.lastError,
				channel: known !== "Discord did not answer.",
			};
		}
	}
}

/** The answer to "is it working?", as one sentence. */
export function headline(views: RepoView[]): string {
	const first = views[0];
	if (!first) return "Nothing tracked here yet";
	const health = views.map((view) => healthOf(view));
	const count = (wanted: RepoHealth) => health.filter((value) => value === wanted).length;

	const failing = count("failing");
	if (failing > 0) {
		const only = views[health.indexOf("failing")] ?? first;
		return failing === 1
			? `${slugOf(only.repo)} can't post to Discord`
			: `${failing} repositories can't post to Discord`;
	}
	if (count("waiting") === views.length) {
		return views.length === 1
			? `Waiting for GitHub's first delivery from ${slugOf(first.repo)}`
			: "Waiting for GitHub's first delivery";
	}
	const posting = count("ok");
	if (posting === 0) return "Nothing is posting right now";
	if (views.length === 1) return `${slugOf(first.repo)} is posting`;
	if (posting === views.length) return `All ${posting} repositories are posting`;
	return `${posting} of ${views.length} repositories are posting`;
}

/** Day by day across several repositories. */
export function sumDays(views: RepoView[]): DayOutcomes[] {
	return Array.from({ length: ACTIVITY_DAYS }, (_, index) =>
		totals(views.flatMap((view) => view.days[index] ?? [])),
	);
}

export function totals(days: DayOutcomes[]): DayOutcomes {
	const sum: DayOutcomes = { posted: 0, skipped: 0, failed: 0, ping: 0 };
	for (const day of days) {
		sum.posted += day.posted;
		sum.skipped += day.skipped;
		sum.failed += day.failed;
		sum.ping += day.ping;
	}
	return sum;
}
