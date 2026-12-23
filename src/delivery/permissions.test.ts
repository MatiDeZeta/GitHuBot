import {
	ChannelFlags,
	ChannelFlagsBitField,
	ChannelType,
	type Client,
	PermissionFlagsBits,
	PermissionsBitField,
} from "discord.js";
import { describe, expect, it } from "vitest";
import {
	fetchVisibleChannel,
	isObfuscated,
	missingChannelAccess,
	missingPermissions,
	requiredPermissions,
} from "./permissions.js";
import { resolveTarget } from "./routing.js";

const grant = (...flags: bigint[]) => new PermissionsBitField(flags);

describe("channel permission check", () => {
	it("needs Send Messages in text channels and forum posts", () => {
		expect(requiredPermissions(ChannelType.GuildText)).toEqual(["ViewChannel", "SendMessages"]);
		expect(requiredPermissions(ChannelType.GuildForum)).toEqual(["ViewChannel", "SendMessages"]);
	});

	it("needs Send Messages in Threads inside a thread", () => {
		expect(requiredPermissions(ChannelType.PublicThread)).toEqual([
			"ViewChannel",
			"SendMessagesInThreads",
		]);
	});

	it("reports exactly what is missing", () => {
		const viewOnly = grant(PermissionFlagsBits.ViewChannel);
		expect(missingPermissions(viewOnly, ChannelType.GuildText)).toEqual(["SendMessages"]);
		expect(missingPermissions(grant(), ChannelType.GuildText)).toEqual([
			"ViewChannel",
			"SendMessages",
		]);
		expect(
			missingPermissions(
				grant(PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages),
				ChannelType.GuildAnnouncement,
			),
		).toEqual([]);
	});

	it("treats Administrator as every permission", () => {
		expect(
			missingPermissions(grant(PermissionFlagsBits.Administrator), ChannelType.PrivateThread),
		).toEqual([]);
	});

	it("treats unknown effective permissions as nothing granted", () => {
		expect(missingPermissions(null, ChannelType.GuildText)).toEqual([
			"ViewChannel",
			"SendMessages",
		]);
	});

	it("reports a channel the bot cannot see as not viewable", async () => {
		const client = {
			user: { id: "1" },
			channels: {
				fetch: async () => {
					throw new Error("Unknown Channel");
				},
			},
		} as unknown as Client;
		expect(await missingChannelAccess(client, "123")).toEqual(["ViewChannel", "SendMessages"]);
	});

	it("reads the bot's effective permissions in a visible channel", async () => {
		const channel = {
			type: ChannelType.GuildText,
			permissionsFor: () => grant(PermissionFlagsBits.ViewChannel),
		};
		const client = {
			user: { id: "1" },
			channels: { fetch: async () => channel },
		} as unknown as Client;
		expect(await missingChannelAccess(client, "123")).toEqual(["SendMessages"]);
	});
});

describe("channels Discord hides from the bot", () => {
	/** What the gateway sends for a channel the bot lacks View Channel on. */
	const stub = {
		id: "123",
		name: "___hidden___",
		type: ChannelType.GuildText,
		flags: new ChannelFlagsBitField(ChannelFlags.ChannelObfuscated),
		permissionsFor: () => grant(PermissionFlagsBits.Administrator),
		isSendable: () => true,
		send: async () => {
			throw new Error("must not be reached");
		},
	};
	const real = { ...stub, name: "changelog", flags: new ChannelFlagsBitField() };

	/** The cache holds the stub; `answer` is what Discord says over HTTP. */
	function clientWith(answer: () => unknown) {
		const calls: unknown[] = [];
		const client = {
			user: { id: "1" },
			channels: {
				fetch: async (_id: string, options?: { force?: boolean }) => {
					calls.push(options);
					return options?.force ? answer() : stub;
				},
			},
		} as unknown as Client;
		return { client, calls };
	}
	const refuse = () => {
		throw new Error("Missing Access");
	};

	it("recognizes a stub by its flag, not its name", () => {
		expect(isObfuscated(stub)).toBe(true);
		expect(isObfuscated({ ...real, name: "___hidden___" })).toBe(false);
		expect(isObfuscated(null)).toBe(false);
		expect(isObfuscated({})).toBe(false);
	});

	it("treats a stub as not visible, whatever permissions it claims", async () => {
		const { client } = clientWith(refuse);
		expect(await fetchVisibleChannel(client, "123")).toBeNull();
		expect(await missingChannelAccess(client, "123")).toEqual(["ViewChannel", "SendMessages"]);
		expect((await resolveTarget(client, "123")).ok).toBe(false);
	});

	it("notices access granted since the stub was cached", async () => {
		const { client, calls } = clientWith(() => real);
		expect(await fetchVisibleChannel(client, "123")).toBe(real);
		expect(calls).toEqual([undefined, { force: true }]);
	});

	it("asks only once for a channel it can see", async () => {
		const calls: unknown[] = [];
		const client = {
			channels: {
				fetch: async (id: string) => {
					calls.push(id);
					return real;
				},
			},
		} as unknown as Client;
		expect(await fetchVisibleChannel(client, "123")).toBe(real);
		expect(calls).toEqual(["123"]);
	});
});
