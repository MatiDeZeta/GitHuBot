import {
	type Channel,
	ChannelFlags,
	ChannelType,
	type Client,
	PermissionFlagsBits,
	type PermissionsBitField,
} from "discord.js";

export type ChannelPermission = "ViewChannel" | "SendMessages" | "SendMessagesInThreads";

const THREAD_TYPES: ReadonlySet<ChannelType> = new Set([
	ChannelType.PublicThread,
	ChannelType.PrivateThread,
	ChannelType.AnnouncementThread,
]);

/**
 * What `send()` in routing.ts needs for each kind of target: threads take
 * "Send Messages in Threads", while text channels and forum/media posts
 * (a new post is a message) take "Send Messages".
 */
export function requiredPermissions(type: ChannelType): ChannelPermission[] {
	return THREAD_TYPES.has(type)
		? ["ViewChannel", "SendMessagesInThreads"]
		: ["ViewChannel", "SendMessages"];
}

/** Administrator implies everything, which `has` accounts for by default. */
export function missingPermissions(
	granted: Readonly<PermissionsBitField> | null,
	type: ChannelType,
): ChannelPermission[] {
	const required = requiredPermissions(type);
	if (!granted) return required;
	return required.filter((name) => !granted.has(PermissionFlagsBits[name]));
}

/**
 * Since 16 November 2026 Discord sends bots a stub for every channel they lack
 * View Channel on: the name is `___hidden___` and the permissions are made up. The
 * flag is the only reliable sign of one, so it is what everything here checks.
 */
export function isObfuscated(channel: unknown): boolean {
	const flags = (channel as { flags?: { has?: (bit: ChannelFlags) => boolean } } | null)?.flags;
	return flags?.has?.(ChannelFlags.ChannelObfuscated) ?? false;
}

/**
 * The channel if the bot can really see it, otherwise null. A cached stub is asked
 * for again over HTTP, where Discord never obfuscates: it answers with the real
 * channel or refuses, so access granted a moment ago counts straight away.
 */
export async function fetchVisibleChannel(
	client: Client,
	channelId: string,
): Promise<Channel | null> {
	const channel = await client.channels.fetch(channelId).catch(() => null);
	if (!isObfuscated(channel)) return channel;
	return client.channels.fetch(channelId, { force: true }).catch(() => null);
}

/**
 * Checks the bot's effective permissions in a channel, so a missing grant
 * surfaces while someone is configuring the repository rather than as a
 * failed delivery later. Empty means the bot can post there.
 */
export async function missingChannelAccess(
	client: Client,
	channelId: string,
): Promise<ChannelPermission[]> {
	const channel = await fetchVisibleChannel(client, channelId);
	// Discord answers "unknown channel" for one the bot cannot see.
	if (!channel || !client.user || !("permissionsFor" in channel)) {
		return ["ViewChannel", "SendMessages"];
	}
	return missingPermissions(channel.permissionsFor(client.user), channel.type);
}
