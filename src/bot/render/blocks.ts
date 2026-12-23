import {
	ActionRowBuilder,
	type APICollapsibleComponent,
	type APIMessageTopLevelComponent,
	ButtonBuilder,
	ButtonStyle,
	ComponentType,
	ContainerBuilder,
	type JSONEncodable,
	MediaGalleryBuilder,
	MediaGalleryItemBuilder,
	MessageFlags,
	SectionBuilder,
	SeparatorBuilder,
	SeparatorSpacingSize,
	TextDisplayBuilder,
	ThumbnailBuilder,
} from "discord.js";

export type V2Component = JSONEncodable<APIMessageTopLevelComponent>;

export interface FormattedMessage {
	components: V2Component[];
	flags: typeof MessageFlags.IsComponentsV2;
}

export const FALLBACK_AVATAR =
	"https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png";

/** Discord rejects messages above these limits outright. */
export const MAX_COMPONENTS = 40;
export const MAX_TEXT_CHARS = 4000;
/** A Section accepts at most three text displays. */
export const MAX_SECTION_TEXTS = 3;
/** A single action row fits five buttons. */
export const MAX_ROW_BUTTONS = 5;

export function text(content: string): TextDisplayBuilder {
	return new TextDisplayBuilder().setContent(content);
}

export function separator(divider = true, large = false): SeparatorBuilder {
	return new SeparatorBuilder()
		.setDivider(divider)
		.setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

export function linkButton(label: string, url: string): ButtonBuilder {
	return new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(truncate(label, 80)).setURL(url);
}

export function row<T extends ButtonBuilder>(...buttons: T[]): ActionRowBuilder<T> {
	return new ActionRowBuilder<T>().addComponents(...buttons.slice(0, MAX_ROW_BUTTONS));
}

/**
 * A Section must carry an accessory, so callers always get a thumbnail. `alt` becomes
 * the thumbnail's description, which screen readers announce instead of "image".
 */
export function thumbnailSection(
	lines: string[],
	thumbnailUrl?: string,
	alt?: string,
): SectionBuilder {
	const section = new SectionBuilder();
	for (const line of lines.slice(0, MAX_SECTION_TEXTS)) {
		section.addTextDisplayComponents(text(line));
	}
	const thumbnail = new ThumbnailBuilder().setURL(safeImageUrl(thumbnailUrl) ?? FALLBACK_AVATAR);
	if (alt) thumbnail.setDescription(truncate(stripInvisible(alt), 1024));
	section.setThumbnailAccessory(thumbnail);
	return section;
}

export function mediaGallery(items: { url: string; alt?: string }[]): MediaGalleryBuilder {
	const gallery = new MediaGalleryBuilder();
	for (const item of items.slice(0, 10)) {
		const builder = new MediaGalleryItemBuilder().setURL(item.url);
		if (item.alt) builder.setDescription(truncate(item.alt, 256));
		gallery.addItems(builder);
	}
	return gallery;
}

export function container(accent: number): ContainerBuilder {
	return new ContainerBuilder().setAccentColor(accent);
}

/**
 * A fold the reader opens in place, released by Discord on 17 December 2026. Plain
 * JSON because discord.js has no builder for it yet; a container only ever calls
 * `toJSON` on what it holds.
 */
export function addCollapsible(target: ContainerBuilder, label: string, content: string): void {
	const collapsible: JSONEncodable<APICollapsibleComponent> = {
		toJSON: () => ({
			type: ComponentType.Collapsible,
			items: [{ label: truncate(label, 100), components: [text(content).toJSON()] }],
		}),
	};
	target.components.push(collapsible as unknown as ContainerBuilder["components"][number]);
}

export function buildMessage(parts: V2Component[]): FormattedMessage {
	return {
		components: parts,
		flags: MessageFlags.IsComponentsV2,
	};
}

/** `<t:unix:R>` renders in each viewer's own timezone and language. */
export function relativeTime(date: Date): string {
	return `<t:${Math.floor(date.getTime() / 1000)}:R>`;
}

export function truncate(value: string, max: number): string {
	if (value.length <= max) return value;
	if (max <= 1) return value.slice(0, max);
	return `${value.slice(0, max - 1)}…`;
}

/**
 * As many whole lines as fit. Cutting through one could split a link or a code span,
 * and an unclosed fence would swallow whatever follows it.
 */
export function fitLines(value: string, max: number): string {
	if (value.length <= max) return value;
	const kept: string[] = [];
	let used = 2;
	for (const line of value.split("\n")) {
		if (used + line.length + 1 > max) break;
		kept.push(line);
		used += line.length + 1;
	}
	if (kept.length === 0) return "";
	const fences = kept.filter((line) => /^(?:> )?```/.test(line));
	if (fences.length % 2 === 1) kept.push(fences[0]?.startsWith("> ") ? "> ```" : "```");
	return [...kept, "…"].join("\n");
}

/** Collapses a multi-line body into a single line, for compact mode. */
export function firstLine(value: string): string {
	const line = value.split(/\r?\n/).find((candidate) => candidate.trim().length > 0);
	return line?.trim() ?? "";
}

/**
 * Zero-width and bidi-override characters render as nothing but let a crafted GitHub
 * login or title visually impersonate another one.
 */
const INVISIBLE_CHARS = /[­​-‏‪-‮⁠-⁤⁦-⁯﻿]/g;

export function stripInvisible(value: string): string {
	return value.replace(INVISIBLE_CHARS, "");
}

/**
 * `<@&id>`, `<#id>` and `</cmd:id>` render as role, channel and command pills. Pings
 * are already blocked by `allowedMentions`, but a pill alone can still pose as a
 * real server role ("@Admins, please verify here"), so untrusted text never gets one.
 */
function neutralizeMentions(value: string): string {
	return value.replace(/<(?=[@#/])/g, "\\<");
}

/**
 * Escapes Discord markdown so issue titles, commit messages and names cannot break the
 * layout. Square brackets are included: `[label](url)` is a masked link, which lets
 * untrusted text put attacker-chosen words on an attacker-chosen URL.
 */
export function escapeMarkdown(value: string): string {
	return neutralizeMentions(stripInvisible(value).replace(/([*_`~|\\>[\]])/g, "\\$1"));
}

/** Undoes our own escaping for places Discord shows as plain text, like thread names. */
export function plainText(value: string): string {
	return value.replace(/\\([*_`~|\\<>[\]#])/g, "$1").replace(/`/g, "");
}

/**
 * Bodies keep most formatting (code blocks, emphasis) because that is the point of
 * quoting them. Two constructs are escaped: `[label](url)`, which lets untrusted text
 * put attacker-chosen words on an attacker-chosen link, and a leading `#`, which
 * renders as a heading even inside a blockquote and can impersonate our own headings.
 */
export function neutralizeBodyMarkdown(value: string): string {
	return neutralizeMentions(
		stripInvisible(value)
			.replace(/([[\]])/g, "\\$1")
			.replace(/^(\s*)(#{1,3})(\s)/gm, "$1\\$2$3")
			// `-# text` is subtext; like a heading it could pass for our own metadata line.
			.replace(/^(\s*)-#(\s)/gm, "$1\\-#$2"),
	);
}

/**
 * Only http(s) URLs are accepted by Discord's media and link components, and
 * nothing else — `javascript:`, `data:`, a custom scheme — belongs in a message.
 */
export function safeUrl(url: string | null | undefined): string | undefined {
	if (!url) return undefined;
	return /^https?:\/\//i.test(url) ? url : undefined;
}

export const safeImageUrl = safeUrl;
export const safeLinkUrl = safeUrl;
