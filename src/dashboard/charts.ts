import type { DayOutcomes } from "../db/types.js";
import { totals } from "./status.js";

/**
 * Charts are plain SVG with presentation attributes, so they need neither a library
 * nor an inline style. Bars are placed in percent and sized in pixels: they fill
 * whatever width there is without stretching corners or strokes.
 */

/** Bottom to top. Failures sit at the open end of the bar, where they stand out. */
const SERIES = [
	{ key: "posted", label: "Posted" },
	{ key: "skipped", label: "Skipped" },
	{ key: "failed", label: "Failed" },
] as const;

const PLOT_HEIGHT = 144;
/** Keeps the top gridline and a full bar off the edge. */
const HEADROOM = 6;

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function num(value: number): string {
	return value.toLocaleString("en-US");
}

/** The next round number that also halves to a whole one, for the two gridlines. */
export function niceTop(peak: number): number {
	for (let power = 1; ; power *= 10) {
		for (const step of [2, 4, 6, 8, 10]) {
			if (step * power >= peak) return step * power;
		}
	}
}

interface Segment {
	key: (typeof SERIES)[number]["key"];
	y: number;
	height: number;
}

/** A day's bar from the baseline up. Any count above zero stays visible. */
function stack(day: DayOutcomes, top: number, height: number, base: number, gap: number) {
	const segments: Segment[] = [];
	let y = base;
	for (const { key } of SERIES) {
		if (day[key] === 0) continue;
		const size = Math.max(2, Math.round((day[key] / top) * height) - gap);
		y -= size;
		segments.push({ key, y, height: size });
		y -= gap;
	}
	return segments;
}

function dayLabel(index: number, length: number, now: number): string {
	const daysAgo = length - 1 - index;
	return daysAgo === 0 ? "Today" : DAY.format(new Date(now - daysAgo * 86_400_000));
}

export function legend(days: DayOutcomes[]): string {
	const sum = totals(days);
	return `<ul class="legend">${SERIES.map(
		({ key, label }) => `<li><i class="${key}"></i>${label} <b>${num(sum[key])}</b></li>`,
	).join("")}</ul>`;
}

/** What became of each day's deliveries, with the same numbers as a table below. */
export function deliveryChart(days: DayOutcomes[], now = Date.now()): string {
	const peak = Math.max(...days.map((day) => day.posted + day.skipped + day.failed));
	const top = niceTop(peak);
	const plot = PLOT_HEIGHT - HEADROOM;
	const slot = 100 / days.length;
	const pct = (value: number) => `${Number(value.toFixed(3))}%`;

	const bars = days
		.map((day, index) => {
			const label = dayLabel(index, days.length, now);
			const parts = SERIES.map((series) => `${num(day[series.key])} ${series.label.toLowerCase()}`);
			const x = index * slot;
			return `<g class="day" data-label="${label}" data-values="${parts.join("|")}"><title>${label}: ${parts.join(", ")}</title><rect class="hit" x="${pct(x)}" y="0" width="${pct(slot)}" height="${PLOT_HEIGHT}"/>${stack(
				day,
				top,
				plot,
				PLOT_HEIGHT,
				2,
			)
				.map(
					(part) =>
						`<rect class="${part.key}" x="${pct(x + slot * 0.14)}" y="${part.y}" width="${pct(slot * 0.72)}" height="${part.height}" rx="2"/>`,
				)
				.join("")}</g>`;
		})
		.join("");

	const line = (y: number) => `<line class="gridline" x1="0" x2="100%" y1="${y}" y2="${y}"/>`;
	const sum = totals(days);
	const summary = `Deliveries per day over ${days.length} days: ${num(sum.posted)} posted, ${num(sum.skipped)} skipped, ${num(sum.failed)} failed.`;

	const rows = days
		.map(
			(day, index) =>
				`<tr><th scope="row">${dayLabel(index, days.length, now)}</th>${SERIES.map(({ key }) => `<td class="num">${num(day[key])}</td>`).join("")}</tr>`,
		)
		.reverse()
		.join("");

	return `<div class="plot" data-chart>
		<div class="ylab" aria-hidden="true"><span>${num(top)}</span><span>${num(top / 2)}</span><span>0</span></div>
		<svg class="bars" width="100%" height="${PLOT_HEIGHT}" role="img" aria-label="${summary}">${line(HEADROOM)}${line(HEADROOM + plot / 2)}${bars}${line(PLOT_HEIGHT - 0.5)}</svg>
		<div class="tip" role="status" hidden></div>
	</div>
	<div class="axis" aria-hidden="true"><span>${dayLabel(0, days.length, now)}</span><span>${dayLabel(Math.floor(days.length / 2), days.length, now)}</span><span>Today</span></div>
	<details class="astable" id="chart-table"><summary>Show as table</summary><div class="scroll"><table class="table"><thead><tr><th>Day (UTC)</th>${SERIES.map(({ label }) => `<th class="num">${label}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

/** The last two weeks at a glance, in the same colours. */
export function sparkline(days: DayOutcomes[]): string {
	const shown = days.slice(-14);
	const top = Math.max(1, ...shown.map((day) => day.posted + day.skipped + day.failed));
	const bars = shown
		.map((day, index) =>
			stack(day, top, 24, 24, 0)
				.map(
					(part) =>
						`<rect class="${part.key}" x="${index * 6 + 1}" y="${part.y}" width="4" height="${part.height}"/>`,
				)
				.join(""),
		)
		.join("");
	const sum = totals(shown);
	return `<svg class="spark" width="84" height="24" viewBox="0 0 84 24" role="img" aria-label="Last ${shown.length} days: ${num(sum.posted)} posted, ${num(sum.skipped)} skipped, ${num(sum.failed)} failed"><line class="gridline" x1="0" x2="84" y1="23.5" y2="23.5"/>${bars}</svg>`;
}
