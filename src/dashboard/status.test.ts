import { describe, expect, it } from "vitest";
import { emptyDays } from "../db/mapping.js";
import { type DayOutcomes, EMPTY_FILTERS, type TrackedRepo } from "../db/types.js";
import { deliveryChart, legend, niceTop, sparkline } from "./charts.js";
import {
	ACTIVITY_DAYS,
	channelLabel,
	explainError,
	headline,
	healthOf,
	type RepoView,
	sumDays,
	troubleOf,
} from "./status.js";

const NOW = Date.UTC(2026, 11, 23, 12);
const DAY = 86_400_000;

function view(
	repo: Partial<TrackedRepo> = {},
	channel: Partial<RepoView["channel"]> = {},
	today: Partial<DayOutcomes> = {},
): RepoView {
	const days = emptyDays(ACTIVITY_DAYS);
	days[days.length - 1] = { posted: 0, skipped: 0, failed: 0, ping: 0, ...today };
	return {
		repo: {
			owner: "acme",
			repo: "app",
			paused: false,
			filters: EMPTY_FILTERS,
			lastDeliveryAt: null,
			lastSuccessAt: null,
			lastErrorAt: null,
			lastError: null,
			createdAt: new Date(NOW - DAY),
			...repo,
		} as TrackedRepo,
		channel: { name: "changelog", problem: null, ...channel },
		days,
	};
}

describe("repository health", () => {
	it("is waiting until GitHub has sent something", () => {
		expect(healthOf(view(), NOW)).toBe("waiting");
		// A test message proves Discord works, not that GitHub is connected.
		const tested = { lastDeliveryAt: new Date(NOW), lastSuccessAt: new Date(NOW) };
		expect(healthOf(view(tested), NOW)).toBe("waiting");
		expect(healthOf(view({}, {}, { ping: 1 }), NOW)).toBe("ok");
		expect(healthOf(view({}, {}, { skipped: 1 }), NOW)).toBe("ok");
	});

	it("does not call an old, quiet repository unconnected", () => {
		// The log is only kept for 30 days, so its silence proves nothing here.
		const quiet = { createdAt: new Date(NOW - 90 * DAY), lastDeliveryAt: new Date(NOW - 60 * DAY) };
		expect(healthOf(view(quiet), NOW)).toBe("ok");
		expect(healthOf(view({ ...quiet, lastDeliveryAt: null }), NOW)).toBe("waiting");
	});

	it("is failing after a failure, until a message arrives again", () => {
		const failed = { lastErrorAt: new Date(NOW), lastSuccessAt: new Date(NOW - 1) };
		expect(healthOf(view(failed), NOW)).toBe("failing");
		const recovered = { lastErrorAt: new Date(NOW - 1), lastSuccessAt: new Date(NOW) };
		expect(healthOf(view(recovered, {}, { posted: 1 }), NOW)).toBe("ok");
	});

	it("is failing as soon as the channel is known to be unusable", () => {
		for (const problem of ["hidden", "deleted", "read-only"] as const) {
			expect(healthOf(view({}, { problem }), NOW)).toBe("failing");
		}
		expect(healthOf(view({ paused: true }, { problem: "hidden" }), NOW)).toBe("paused");
	});
});

describe("wording", () => {
	const ok = () => view({ createdAt: new Date() }, {}, { posted: 1 });
	const failing = () => view({ createdAt: new Date() }, { name: null, problem: "hidden" });
	const waiting = () => view({ createdAt: new Date() });
	const paused = () => view({ createdAt: new Date(), paused: true });

	it("answers whether it is working in one sentence", () => {
		expect(headline([])).toBe("Nothing tracked here yet");
		expect(headline([ok()])).toBe("acme/app is posting");
		expect(headline([ok(), ok()])).toBe("All 2 repositories are posting");
		expect(headline([ok(), paused()])).toBe("1 of 2 repositories are posting");
		expect(headline([ok(), failing()])).toBe("acme/app can't post to Discord");
		expect(headline([failing(), failing()])).toBe("2 repositories can't post to Discord");
		expect(headline([waiting()])).toBe("Waiting for GitHub's first delivery from acme/app");
		expect(headline([paused()])).toBe("Nothing is posting right now");
	});

	it("never shows an id or a placeholder in place of a channel name", () => {
		expect(channelLabel({ name: "ci", problem: null })).toBe("#ci");
		expect(channelLabel({ name: null, problem: "hidden" })).toBe("a channel the bot can't see");
		expect(channelLabel({ name: null, problem: "deleted" })).toBe("a deleted channel");
		// Known to exist, but not something this member may be told the name of.
		expect(channelLabel({ name: null, problem: null })).toBe("a private channel");
	});

	it("explains the errors people run into and passes on the rest", () => {
		expect(explainError(null)).toBeNull();
		expect(explainError("Missing Access")).toBe("The bot can't see the channel.");
		expect(explainError("Channel 123 is unsupported")).toContain("that kind of channel");
		expect(explainError("Something new")).toBeNull();

		const known = troubleOf(view({ lastError: "Missing Permissions" }));
		expect(known.raw).toBeNull();
		expect(known.why).toContain("isn't allowed to post");
		expect(troubleOf(view({ lastError: "Something new" })).raw).toBe("Something new");
		// Another channel would not help while Discord is down.
		expect(troubleOf(view({ lastError: "Service Unavailable" })).channel).toBe(false);
	});
});

describe("charts", () => {
	it("tops the axis with a round number that halves to a whole one", () => {
		for (const peak of [0, 1, 2, 3, 7, 11, 40, 41, 99, 101, 1234]) {
			const top = niceTop(peak);
			expect(top).toBeGreaterThanOrEqual(peak);
			expect(Number.isInteger(top / 2)).toBe(true);
		}
		expect(niceTop(41)).toBe(60);
		expect(niceTop(1234)).toBe(2000);
	});

	it("adds repositories up day by day", () => {
		const days = sumDays([view({}, {}, { posted: 2, failed: 1 }), view({}, {}, { posted: 3 })]);
		expect(days).toHaveLength(ACTIVITY_DAYS);
		expect(days.at(-1)).toEqual({ posted: 5, skipped: 0, failed: 1, ping: 0 });
		expect(sumDays([])).toHaveLength(ACTIVITY_DAYS);
	});

	it("draws failures and gives the same numbers in the table", () => {
		const { days } = view({}, {}, { posted: 1200, skipped: 3, failed: 1 });
		const chart = deliveryChart(days, NOW);
		expect(chart).toContain('<rect class="failed"');
		expect(chart).toContain("1,200 posted, 3 skipped, 1 failed.");
		expect(chart).toContain(
			'<tr><th scope="row">Today</th><td class="num">1,200</td><td class="num">3</td><td class="num">1</td></tr>',
		);
		expect(chart).toContain('<th scope="row">24 Nov</th>');
		expect(chart.match(/<g class="day"/g)).toHaveLength(ACTIVITY_DAYS);
		expect(legend(days)).toContain("Failed <b>1</b>");
		expect(sparkline(days)).toContain("Last 14 days: 1,200 posted, 3 skipped, 1 failed");
	});

	it("keeps a single failure visible next to a tall bar", () => {
		const { days } = view({}, {}, { posted: 5000, failed: 1 });
		const height = /<rect class="failed"[^>]* height="(\d+)"/.exec(deliveryChart(days, NOW))?.[1];
		expect(Number(height)).toBeGreaterThanOrEqual(2);
	});

	it("draws an empty chart without a broken number in it", () => {
		const chart = deliveryChart(emptyDays(ACTIVITY_DAYS), NOW);
		expect(chart).not.toMatch(/NaN|Infinity/);
	});
});
