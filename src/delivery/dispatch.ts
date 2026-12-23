import {
	type Client,
	DiscordAPIError,
	type MessageCreateOptions,
	RESTJSONErrorCodes,
	TextDisplayBuilder,
} from "discord.js";
import { plainText } from "../bot/render/blocks.js";
import { buildEventTemplate } from "../bot/render/events/index.js";
import { type RenderOptions, renderTemplate } from "../bot/render/render.js";
import type { EventTemplate } from "../bot/render/template.js";
import { DEFAULT_DISPLAY_MODE } from "../bot/render/template.js";
import { DEFAULT_THEME } from "../bot/render/theme.js";
import type { EventType } from "../config/events.js";
import type { Logger } from "../config/logger.js";
import type { GuildSettings, RepoRepository, TrackedRepo } from "../db/types.js";
import { type AppLocale, DEFAULT_LOCALE, resolveText } from "../i18n/index.js";
import { metrics } from "../metrics.js";
import { maybeAlert } from "./alerts.js";
import { applyFilters, type FilterReason } from "./filters.js";
import { planMentions } from "./mentions.js";
import { resolveChannelId, resolveTarget, send } from "./routing.js";

export interface DispatchContext {
	client: Client;
	repository: RepoRepository;
	logger: Logger;
	/** Instance-wide fallbacks from the environment. */
	defaults: {
		locale: AppLocale;
		theme: RenderOptions["theme"];
		mode: RenderOptions["mode"];
	};
}

export type DispatchOutcome =
	| { status: "delivered" }
	| { status: "paused" }
	| { status: "disabled" }
	| { status: "filtered"; reason: FilterReason }
	| { status: "no_message" }
	| { status: "bad_channel"; channelId: string }
	| { status: "failed"; error: string };

/** Repo setting wins, then guild setting, then the instance default. */
export function renderOptionsFor(
	tracked: TrackedRepo | null,
	guild: GuildSettings | null,
	defaults: DispatchContext["defaults"],
): RenderOptions {
	return {
		theme: tracked?.theme ?? guild?.defaultTheme ?? defaults.theme ?? DEFAULT_THEME,
		mode:
			tracked?.displayMode ?? guild?.defaultDisplayMode ?? defaults.mode ?? DEFAULT_DISPLAY_MODE,
		locale: tracked?.locale ?? guild?.locale ?? defaults.locale ?? DEFAULT_LOCALE,
	};
}

export async function dispatchEvent(
	ctx: DispatchContext,
	tracked: TrackedRepo,
	eventType: EventType,
	payload: unknown,
	guild: GuildSettings | null,
): Promise<DispatchOutcome> {
	if (tracked.paused) return { status: "paused" };
	if (!tracked.enabledEvents.includes(eventType)) return { status: "disabled" };

	const filtered = applyFilters(tracked.filters, eventType, payload);
	if (!filtered.deliver) {
		metrics.recordFiltered();
		return { status: "filtered", reason: filtered.reason ?? "branch" };
	}

	const template = buildEventTemplate(eventType, payload);
	if (!template) return { status: "no_message" };

	const options = renderOptionsFor(tracked, guild, ctx.defaults);
	const outcome = await deliverTemplate(ctx, tracked, eventType, template, options);
	// Real deliveries only: `/repo test` reports its own result to whoever ran it.
	await maybeAlert(ctx, tracked, guild, outcome, resolveChannelId(tracked, eventType), options);
	return outcome;
}

/** Shared by real deliveries and `/repo test`. */
export async function deliverTemplate(
	ctx: DispatchContext,
	tracked: TrackedRepo,
	eventType: EventType,
	template: EventTemplate,
	options: RenderOptions,
): Promise<DispatchOutcome> {
	const channelId = resolveChannelId(tracked, eventType);
	const route = await resolveTarget(ctx.client, channelId);
	if (!route.ok) {
		await ctx.repository.recordDeliveryResult({
			trackingId: tracked.trackingId,
			success: false,
			error: `Channel ${channelId} is ${route.reason}`,
		});
		metrics.recordFailed();
		return { status: "bad_channel", channelId };
	}

	const mentions = planMentions(tracked, eventType);
	const compose = (fold: boolean): MessageCreateOptions => {
		const rendered = renderTemplate(template, options, { fold });
		return {
			components: mentions.line
				? [new TextDisplayBuilder().setContent(mentions.line), ...rendered.components]
				: rendered.components,
			flags: rendered.flags,
			allowedMentions: mentions.allowedMentions,
		};
	};

	// Thread names are plain text, so markdown escapes and code ticks would show literally.
	const threadName = plainText(`${resolveText(options.locale, template.title)} · ${template.repo}`);

	try {
		try {
			await send(route.target, compose(true), threadName);
		} catch (err) {
			// The fold is the newest thing in the message, so it is the first suspect when
			// Discord calls the message invalid. Nothing was posted: try once without it.
			if (!template.more || !isInvalidMessage(err)) throw err;
			ctx.logger.warn(
				{ err, eventType, channelId },
				"Discord refused the message; sending it unfolded",
			);
			await send(route.target, compose(false), threadName);
		}
	} catch (err) {
		const error = err instanceof Error ? err.message : String(err);
		ctx.logger.error({ err, eventType, channelId }, "Failed to deliver to Discord");
		await ctx.repository.recordDeliveryResult({
			trackingId: tracked.trackingId,
			success: false,
			error,
		});
		metrics.recordFailed();
		return { status: "failed", error };
	}

	await ctx.repository.recordDeliveryResult({
		trackingId: tracked.trackingId,
		success: true,
	});
	metrics.recordDelivered(eventType, `${tracked.owner}/${tracked.repo}`, tracked.guildId);
	return { status: "delivered" };
}

function isInvalidMessage(err: unknown): boolean {
	return (
		err instanceof DiscordAPIError && err.code === RESTJSONErrorCodes.InvalidFormBodyOrContentType
	);
}
