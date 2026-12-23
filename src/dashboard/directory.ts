import { ChannelType, type Client, type GuildMember, PermissionFlagsBits } from "discord.js";
import { fetchVisibleChannel, isObfuscated, missingPermissions } from "../delivery/permissions.js";

export interface DirectoryChannel {
	id: string;
	name: string;
	/** Forum and media channels get a thread per event rather than a message. */
	kind: "text" | "announcement" | "forum" | "thread";
	/** False when the bot can see the channel but not send in it. */
	canPost: boolean;
}

export interface DirectoryRole {
	id: string;
	name: string;
}

export interface GuildDirectory {
	/** False when the bot is not in the server (or Discord has not sent it yet). */
	available: boolean;
	channels: DirectoryChannel[];
	roles: DirectoryRole[];
	/** Whether the server has channels the bot cannot see, and so cannot list. */
	hasHidden: boolean;
}

const KINDS: Partial<Record<ChannelType, DirectoryChannel["kind"]>> = {
	[ChannelType.GuildText]: "text",
	[ChannelType.GuildAnnouncement]: "announcement",
	[ChannelType.GuildForum]: "forum",
	[ChannelType.GuildMedia]: "forum",
	[ChannelType.PublicThread]: "thread",
	[ChannelType.PrivateThread]: "thread",
	[ChannelType.AnnouncementThread]: "thread",
};

const EMPTY: GuildDirectory = { available: false, channels: [], roles: [], hasHidden: false };

/**
 * Manage Server does not let someone see a private channel, so neither may the
 * dashboard: a channel is offered, and accepted, only if the signed-in member
 * can view it in Discord. Otherwise the pickers would list the names of hidden
 * channels, and a form post could aim a repository's messages into one.
 */
function visibleTo(channel: unknown, viewer: GuildMember | null | undefined): boolean {
	if (viewer === undefined) return true;
	if (viewer === null) return false;
	const permissionsFor = (channel as { permissionsFor?: unknown }).permissionsFor;
	// Every real server channel has it; only a non-server channel would not, and
	// those are already rejected by the `guildId` and kind checks.
	if (typeof permissionsFor !== "function") return true;
	const permissions = permissionsFor.call(channel, viewer) as {
		has(bit: bigint): boolean;
	} | null;
	return permissions?.has(PermissionFlagsBits.ViewChannel) ?? false;
}

/** What the bot is missing to post in a channel; empty when unknown, as at startup. */
function missingFor(client: Client, channel: unknown): string[] {
	const { permissionsFor, type } = channel as { permissionsFor?: unknown; type: ChannelType };
	if (!client.user || typeof permissionsFor !== "function") return [];
	const granted = permissionsFor.call(channel, client.user);
	return granted ? missingPermissions(granted, type) : [];
}

export interface ChannelStatus {
	/** Null when there is no name the signed-in member may be shown. */
	name: string | null;
	/** Why a message to it would not arrive, or null while nothing is known to be wrong. */
	problem: "hidden" | "deleted" | "read-only" | null;
}

/**
 * "It is gone" and "the bot may not see it" are answered over HTTP, and a page that
 * refreshes itself would ask again every few seconds. Neither answer names the
 * channel, so it can be shared between viewers.
 */
const UNREACHABLE_TTL_MS = 30_000;
const unreachable = new Map<string, { status: ChannelStatus; until: number }>();

/**
 * The state of a channel a repository already posts to, so trouble shows before a
 * delivery fails. The name is withheld from a member who cannot view the channel in
 * Discord, for the same reason the pickers leave it out.
 */
export async function channelStatus(
	client: Client,
	channelId: string,
	viewer?: GuildMember | null,
): Promise<ChannelStatus> {
	let channel: unknown = client.channels.cache?.get(channelId);
	if (!channel) {
		const known = unreachable.get(channelId);
		if (known && known.until > Date.now()) return known.status;
		unreachable.delete(channelId);
		try {
			channel = await client.channels.fetch(channelId);
		} catch (err) {
			// 10003 is "unknown channel", 50001 "missing access". Anything else is an
			// outage, which says nothing about the channel.
			const code = (err as { code?: unknown }).code;
			const status: ChannelStatus = {
				name: null,
				problem: code === 10003 ? "deleted" : code === 50001 ? "hidden" : null,
			};
			if (unreachable.size >= MAX_CACHED) unreachable.clear();
			unreachable.set(channelId, { status, until: Date.now() + UNREACHABLE_TTL_MS });
			return status;
		}
	}
	if (!channel) return { name: null, problem: "deleted" };
	if (isObfuscated(channel)) return { name: null, problem: "hidden" };

	const { name } = channel as { name?: unknown };
	const missing = missingFor(client, channel);
	return {
		name: typeof name === "string" && visibleTo(channel, viewer) ? name : null,
		problem: missing.includes("ViewChannel") ? "hidden" : missing.length > 0 ? "read-only" : null,
	};
}

/**
 * The channels and roles the dashboard offers in its pickers, read from the
 * gateway cache the bot already keeps — no extra Discord request per page.
 * With a `viewer`, channels that member cannot see are left out.
 */
export function guildDirectory(
	client: Client,
	guildId: string,
	viewer?: GuildMember | null,
): GuildDirectory {
	const guild = client.guilds?.cache?.get(guildId);
	if (!guild) return EMPTY;

	let hasHidden = false;
	const channels: (DirectoryChannel & { position: number })[] = [];
	for (const channel of guild.channels.cache.values()) {
		const kind = KINDS[channel.type];
		if (!kind) continue;
		if (isObfuscated(channel)) {
			hasHidden = true;
			continue;
		}
		if (!visibleTo(channel, viewer)) continue;
		channels.push({
			id: channel.id,
			name: channel.name,
			kind,
			canPost: missingFor(client, channel).length === 0,
			position: "rawPosition" in channel ? channel.rawPosition : Number.MAX_SAFE_INTEGER,
		});
	}
	channels.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

	const roles = [...guild.roles.cache.values()]
		// @everyone shares the server's id, and a managed role belongs to an integration.
		.filter((role) => role.id !== guild.id && !role.managed)
		.sort((a, b) => b.position - a.position)
		.map((role) => ({ id: role.id, name: role.name }));

	return {
		available: true,
		channels: channels.map(({ position: _position, ...channel }) => channel),
		roles,
		hasHidden,
	};
}

/**
 * Whether `channelId` is somewhere this server's settings may point at. Without
 * this check a form post could name a channel in a *different* server the bot is
 * in, and that server would start receiving another's changelog.
 */
export async function channelInGuild(
	client: Client,
	guildId: string,
	channelId: string,
	viewer?: GuildMember | null,
): Promise<boolean> {
	if (!/^\d{17,20}$/.test(channelId)) return false;
	const channel = await fetchVisibleChannel(client, channelId);
	if (!channel || !("guildId" in channel) || channel.guildId !== guildId) return false;
	if (KINDS[channel.type] === undefined) return false;
	return visibleTo(channel, viewer);
}

export function roleInGuild(client: Client, guildId: string, roleId: string): boolean {
	if (!/^\d{17,20}$/.test(roleId) || roleId === guildId) return false;
	return client.guilds?.cache?.get(guildId)?.roles.cache.has(roleId) ?? false;
}

const RECHECK_MS = 60_000;
const MAX_CACHED = 5_000;

export interface Standing {
	/** Whether this person holds Manage Server (or owns the server) right now. */
	allowed: boolean;
	/** Their membership, for per-channel visibility. Null when they are not a member. */
	member: GuildMember | null;
}

const verified = new Map<string, Standing & { at: number }>();

/**
 * The session records who managed which server at sign-in, and lasts for hours,
 * so it is only a hint. Every page and every change asks Discord — through the
 * bot's own view of the server — whether this person still has Manage Server.
 * Cached briefly so a burst of requests costs one lookup.
 */
export async function standingOf(
	client: Client,
	guildId: string,
	userId: string,
	now = Date.now(),
): Promise<Standing> {
	const key = `${guildId}:${userId}`;
	const cached = verified.get(key);
	if (cached && now - cached.at < RECHECK_MS) return cached;

	const standing = await lookUp(client, guildId, userId);
	if (verified.size >= MAX_CACHED) verified.clear();
	verified.set(key, { ...standing, at: now });
	return standing;
}

export async function stillManages(
	client: Client,
	guildId: string,
	userId: string,
	now = Date.now(),
): Promise<boolean> {
	return (await standingOf(client, guildId, userId, now)).allowed;
}

async function lookUp(client: Client, guildId: string, userId: string): Promise<Standing> {
	const guild = client.guilds?.cache?.get(guildId);
	if (!guild) return { allowed: false, member: null };
	// `force` is the point of the whole check. The bot runs without the
	// GuildMembers intent, so Discord never tells it when a member's roles change
	// or when they leave: a member already in discord.js's cache keeps the roles
	// they had when first fetched. Reading that cache would report Manage Server
	// for someone demoted or kicked since — until the bot restarted.
	const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
	if (guild.ownerId === userId) return { allowed: true, member };
	return {
		allowed: member?.permissions.has(PermissionFlagsBits.ManageGuild) ?? false,
		member,
	};
}

export function resetPermissionCache(): void {
	verified.clear();
	unreachable.clear();
}
