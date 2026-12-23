import {
	ChannelFlags,
	ChannelFlagsBitField,
	ChannelType,
	type Client,
	type GuildMember,
	PermissionFlagsBits,
	PermissionsBitField,
} from "discord.js";
import { beforeEach, describe, expect, it } from "vitest";
import {
	channelInGuild,
	channelStatus,
	guildDirectory,
	resetPermissionCache,
} from "./directory.js";

const GUILD = "111111111111111111";
const BOT = { id: "1" };
const VIEWER = { id: "2" } as unknown as GuildMember;
const POST = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages;

interface Options {
	bot?: bigint;
	viewer?: bigint;
	hidden?: boolean;
}

function channel(id: string, name: string, { bot = POST, viewer = POST, hidden }: Options = {}) {
	return {
		id,
		// What Discord sends in place of a channel the bot may not view.
		name: hidden ? "___hidden___" : name,
		guildId: GUILD,
		type: ChannelType.GuildText,
		rawPosition: 0,
		flags: new ChannelFlagsBitField(hidden ? ChannelFlags.ChannelObfuscated : 0),
		permissionsFor: (who: { id: string }) =>
			new PermissionsBitField(who.id === BOT.id ? bot : viewer),
	};
}

function clientWith(cached: ReturnType<typeof channel>[], fetched?: () => unknown) {
	const cache = new Map(cached.map((entry) => [entry.id, entry]));
	let requests = 0;
	const client = {
		user: BOT,
		guilds: {
			cache: new Map([[GUILD, { id: GUILD, channels: { cache }, roles: { cache: new Map() } }]]),
		},
		channels: {
			cache,
			fetch: async (id: string, options?: { force?: boolean }) => {
				if (!options?.force && cache.has(id)) return cache.get(id);
				requests++;
				if (!fetched) throw Object.assign(new Error("Missing Access"), { code: 50001 });
				return fetched();
			},
		},
	} as unknown as Client;
	return { client, requests: () => requests };
}

const ID = "444444444444444444";
const OTHER = "444444444444444445";

describe("channels the dashboard shows", () => {
	beforeEach(resetPermissionCache);

	it("leaves out channels Discord hides from the bot, and says that there are some", () => {
		const { client } = clientWith([
			channel(ID, "changelog"),
			channel(OTHER, "x", { hidden: true }),
		]);
		const directory = guildDirectory(client, GUILD, VIEWER);
		expect(directory.channels.map(({ name }) => name)).toEqual(["changelog"]);
		expect(directory.hasHidden).toBe(true);
		expect(guildDirectory(clientWith([channel(ID, "a")]).client, GUILD, VIEWER).hasHidden).toBe(
			false,
		);
	});

	it("marks a channel the bot can see but not post in", () => {
		const { client } = clientWith([channel(ID, "news", { bot: PermissionFlagsBits.ViewChannel })]);
		expect(guildDirectory(client, GUILD, VIEWER).channels[0]?.canPost).toBe(false);
	});

	it("does not accept a hidden channel from a form", async () => {
		const { client } = clientWith([channel(ID, "x", { hidden: true })]);
		expect(await channelInGuild(client, GUILD, ID, VIEWER)).toBe(false);
	});
});

describe("the state of a repository's channel", () => {
	beforeEach(resetPermissionCache);
	const statusOf = (client: Client, viewer: GuildMember | null = VIEWER) =>
		channelStatus(client, ID, viewer);

	it("names a channel that works", async () => {
		const { client, requests } = clientWith([channel(ID, "changelog")]);
		expect(await statusOf(client)).toEqual({ name: "changelog", problem: null });
		expect(requests()).toBe(0);
	});

	it("reports a hidden channel without its placeholder name", async () => {
		const { client } = clientWith([channel(ID, "x", { hidden: true })]);
		expect(await statusOf(client)).toEqual({ name: null, problem: "hidden" });
	});

	it("reports a channel the bot may not post in", async () => {
		const { client } = clientWith([channel(ID, "news", { bot: PermissionFlagsBits.ViewChannel })]);
		expect(await statusOf(client)).toEqual({ name: "news", problem: "read-only" });
	});

	it("withholds the name of a channel the signed-in member cannot view", async () => {
		const { client } = clientWith([channel(ID, "layoffs", { viewer: 0n })]);
		expect(await statusOf(client)).toEqual({ name: null, problem: null });
		expect(await statusOf(client, null)).toEqual({ name: null, problem: null });
	});

	it("tells a deleted channel from a hidden one, and neither from an outage", async () => {
		const failWith = (code: number) => () => {
			throw Object.assign(new Error("no"), { code });
		};
		expect((await statusOf(clientWith([], failWith(10003)).client)).problem).toBe("deleted");
		resetPermissionCache();
		expect((await statusOf(clientWith([], failWith(50001)).client)).problem).toBe("hidden");
		resetPermissionCache();
		expect((await statusOf(clientWith([], failWith(0)).client)).problem).toBeNull();
	});

	it("does not ask Discord again on every refresh of the page", async () => {
		const { client, requests } = clientWith([]);
		await statusOf(client);
		await statusOf(client);
		expect(requests()).toBe(1);
	});
});
