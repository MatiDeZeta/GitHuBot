import { ChannelType, type Client, ComponentType, DiscordAPIError } from "discord.js";
import { describe, expect, it } from "vitest";
import { sampleTemplate } from "../bot/render/samples.js";
import type { EventType } from "../config/events.js";
import { createLogger } from "../config/logger.js";
import { EMPTY_FILTERS, type TrackedRepo } from "../db/types.js";
import { type DispatchContext, deliverTemplate } from "./dispatch.js";

const tracked = {
	guildId: "g1",
	owner: "acme",
	repo: "app",
	channelId: "444444444444444444",
	trackingId: "t1",
	enabledEvents: ["push"],
	filters: EMPTY_FILTERS,
	eventRoutes: {},
	mentionRules: {},
} as unknown as TrackedRepo;

function refusal(code: number, message: string): DiscordAPIError {
	return new DiscordAPIError({ code, message }, code, 400, "POST", "https://discord.test", {
		body: undefined,
		files: undefined,
	});
}

/** A channel that answers each message in turn with an error, or accepts it. */
function setup(answers: (Error | null)[]) {
	const sent: string[] = [];
	const results: { success: boolean; error?: string }[] = [];
	const channel = {
		id: tracked.channelId,
		type: ChannelType.GuildText,
		guild: { id: "g1" },
		send: async (message: { components: { toJSON(): unknown }[] }) => {
			sent.push(JSON.stringify(message.components.map((component) => component.toJSON())));
			const answer = answers.shift();
			if (answer) throw answer;
		},
	};
	const ctx = {
		client: { channels: { fetch: async () => channel } } as unknown as Client,
		repository: {
			recordDeliveryResult: async (result: { success: boolean; error?: string }) => {
				results.push(result);
			},
		},
		logger: createLogger({ NODE_ENV: "test", LOG_LEVEL: "silent" } as never),
		defaults: { locale: "en", theme: "default", mode: "detailed" },
	} as unknown as DispatchContext;
	const deliver = (event: EventType) =>
		deliverTemplate(
			ctx,
			tracked,
			event,
			sampleTemplate(event, "acme/app", "https://github.com/acme/app", { login: "ada" }),
			{ theme: "default", mode: "detailed", locale: "en" },
		);
	return { sent, results, deliver };
}

const FOLD = `"type":${ComponentType.Collapsible}`;

describe("delivering a message with a fold", () => {
	it("sends the fold when Discord accepts it", async () => {
		const { sent, results, deliver } = setup([]);
		expect(await deliver("push")).toEqual({ status: "delivered" });
		expect(sent).toHaveLength(1);
		expect(sent[0]).toContain(FOLD);
		expect(results).toEqual([{ trackingId: "t1", success: true }]);
	});

	it("sends it unfolded when Discord calls the message invalid", async () => {
		const { sent, results, deliver } = setup([refusal(50035, "Invalid Form Body")]);
		expect(await deliver("push")).toEqual({ status: "delivered" });
		expect(sent).toHaveLength(2);
		expect(sent[1]).not.toContain(FOLD);
		expect(sent[1]).toContain("more");
		// One delivery, one result: the first attempt posted nothing.
		expect(results).toEqual([{ trackingId: "t1", success: true }]);
	});

	it("tries again only once", async () => {
		const invalid = () => refusal(50035, "Invalid Form Body");
		const { sent, deliver } = setup([invalid(), invalid(), invalid()]);
		expect(await deliver("push")).toMatchObject({ status: "failed" });
		expect(sent).toHaveLength(2);
	});

	it("does not repeat a message that failed for any other reason", async () => {
		const denied = setup([refusal(50013, "Missing Permissions")]);
		expect(await denied.deliver("push")).toMatchObject({ status: "failed" });
		expect(denied.sent).toHaveLength(1);

		// The connection broke, so the message may well have been posted.
		const broken = setup([new Error("fetch failed")]);
		expect(await broken.deliver("push")).toMatchObject({ status: "failed" });
		expect(broken.sent).toHaveLength(1);

		// Nothing was folded, so there is nothing to leave out.
		const plain = setup([refusal(50035, "Invalid Form Body")]);
		expect(await plain.deliver("workflow_run")).toMatchObject({ status: "failed" });
		expect(plain.sent).toHaveLength(1);
	});
});
