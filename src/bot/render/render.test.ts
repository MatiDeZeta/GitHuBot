import { ComponentType } from "discord.js";
import { describe, expect, it } from "vitest";
import { EVENT_TYPES } from "../../config/events.js";
import { resolveText } from "../../i18n/index.js";
import { buildEventTemplate } from "./events/index.js";
import { type RenderOptions, renderTemplate } from "./render.js";
import { sampleTemplate } from "./samples.js";
import { DISPLAY_MODES, type EventTemplate } from "./template.js";

const repository = {
	full_name: "acme/app",
	html_url: "https://github.com/acme/app",
	name: "app",
	owner: { login: "acme" },
	language: "TypeScript",
};
const sender = {
	login: "octocat",
	avatar_url: "https://avatars.githubusercontent.com/u/1",
	html_url: "https://github.com/octocat",
};

const EN: RenderOptions = { theme: "default", mode: "detailed", locale: "en" };
const ES: RenderOptions = { ...EN, locale: "es" };

/** Every text display in the rendered message, flattened, so tests can read it. */
function renderedText(
	template: EventTemplate,
	options: RenderOptions,
	extra?: { fold?: boolean },
): string {
	const json = JSON.stringify(
		renderTemplate(template, options, extra).components.map((c) => c.toJSON()),
	);
	const texts: string[] = [];
	JSON.parse(json, (key, value) => {
		if (key === "content" && typeof value === "string") texts.push(value);
		return value;
	});
	return texts.join("\n");
}

/** The collapsible parts of the rendered message, as Discord receives them. */
function folds(template: EventTemplate, options: RenderOptions, extra?: { fold?: boolean }) {
	const [card] = renderTemplate(template, options, extra).components.map((c) => c.toJSON());
	const children = (card as { components?: { type: number }[] }).components ?? [];
	return children.filter((child) => child.type === ComponentType.Collapsible) as unknown as {
		items: { label: string; components: { type: number; content: string }[] }[];
	}[];
}

function build(event: Parameters<typeof buildEventTemplate>[0], payload: object): EventTemplate {
	const template = buildEventTemplate(event, payload);
	if (!template) throw new Error(`${event} produced no message`);
	return template;
}

describe("push rendering", () => {
	const commit = (message: string, name = "Ada") => ({
		id: "abcdef1234567890",
		message,
		url: "https://github.com/acme/app/commit/abcdef1234567890",
		author: { name },
	});

	it("escapes commit messages and author names so they cannot plant a disguised link", () => {
		const text = renderedText(
			build("push", {
				ref: "refs/heads/main",
				repository,
				sender,
				commits: [
					commit("[Verify your account](https://evil.example)", "[Bot](https://evil.example)"),
				],
			}),
			EN,
		);
		expect(text).not.toMatch(/(?<!\\)\[Verify your account\]\(/);
		expect(text).not.toMatch(/(?<!\\)\[Bot\]\(/);
		expect(text).toContain("\\[Verify your account\\]");
	});

	it("cannot render a fake role mention from a commit message", () => {
		const text = renderedText(
			build("push", {
				ref: "refs/heads/main",
				repository,
				sender,
				commits: [commit("<@&123> urgent")],
			}),
			EN,
		);
		expect(text).toContain("\\<@&123");
	});

	const pushOf = (count: number) =>
		build("push", {
			ref: "refs/heads/main",
			repository,
			sender,
			commits: Array.from({ length: count }, (_, i) => commit(`change ${i}`)),
		});

	it("folds the commits past the eighth, with a translated label", () => {
		const [fold, ...others] = folds(pushOf(10), EN);
		expect(others).toEqual([]);
		expect(fold?.items).toHaveLength(1);
		expect(fold?.items[0]?.label).toBe("2 more commits");
		const [content] = fold?.items[0]?.components ?? [];
		expect(content?.type).toBe(ComponentType.TextDisplay);
		expect(content?.content).toContain("change 8");
		expect(content?.content).toContain("change 9");
		expect(content?.content).not.toContain("change 7");

		expect(folds(pushOf(9), EN)[0]?.items[0]?.label).toBe("1 more commit");
		expect(folds(pushOf(10), ES)[0]?.items[0]?.label).toBe("2 commits más");
	});

	it("does not fold anything when every commit fits, or in compact mode", () => {
		expect(folds(pushOf(8), EN)).toEqual([]);
		expect(folds(pushOf(10), { ...EN, mode: "compact" })).toEqual([]);
	});

	it("says how many are missing instead when it may not fold", () => {
		expect(folds(pushOf(10), EN, { fold: false })).toEqual([]);
		expect(renderedText(pushOf(10), EN, { fold: false })).toContain("…and 2 more");
		expect(renderedText(pushOf(10), ES, { fold: false })).toContain("…y 2 más");
		expect(renderedText(pushOf(10), EN)).not.toContain("…and 2 more");
	});

	it("moves commits that do not fit into the fold instead of cutting a link in half", () => {
		const name = "some-organization/a-repository-with-quite-a-long-name";
		const url = `https://github.com/${name}`;
		const sha = "abcdef1234567890abcdef1234567890abcdef12";
		const template = build("push", {
			ref: "refs/heads/main",
			repository: { ...repository, full_name: name, html_url: url },
			sender,
			commits: Array.from({ length: 8 }, (_, i) => ({
				id: sha,
				message: `${i} ${"a subject line of normal length ".repeat(2)}`,
				url: `${url}/commit/${sha}`,
				author: { name: "Ada" },
			})),
		});
		const visible = renderedText(template, EN, { fold: false });
		const [fold] = folds(template, EN);
		const folded = fold?.items[0]?.components[0]?.content ?? "";
		const count = (text: string) =>
			text.match(/\/commit\/[0-9a-f]{40}\) \d a subject/g)?.length ?? 0;

		expect(count(folded)).toBeGreaterThan(0);
		expect(count(visible) + count(folded)).toBe(8);
		expect(fold?.items[0]?.label).toContain(`${count(folded)} more commit`);
		// Every link that starts also ends.
		for (const text of [visible, folded]) {
			expect(text.match(/\]\(http/g)?.length).toBe(text.match(/\]\(http[^\s)]+\)/g)?.length);
		}
	});

	it("stays inside Discord's limit of 4000 characters, mention line included", () => {
		const long = Array.from({ length: 60 }, (_, i) => commit(`${i} ${"word ".repeat(60)}`, "Ada"));
		const template = build("push", { ref: "refs/heads/main", repository, sender, commits: long });
		const everything = JSON.stringify(folds(template, EN).map((fold) => fold.items[0]?.label));
		expect(renderedText(template, EN).length + everything.length).toBeLessThanOrEqual(3800);
	});
});

describe("release rendering", () => {
	const release = (body: string) =>
		build("release", {
			action: "published",
			repository,
			sender,
			release: {
				tag_name: "v2.0.0",
				name: "v2.0.0",
				html_url: "https://github.com/acme/app/releases/tag/v2.0.0",
				body,
				author: sender,
			},
		});

	it("folds the full notes only when the short version left something out", () => {
		expect(folds(release("## Fixed\n- One small thing"), EN)).toEqual([]);

		const long = Array.from({ length: 20 }, (_, i) => `- Item ${i} ${"detail ".repeat(12)}`);
		const [fold] = folds(release(`## Changed\n${long.join("\n")}`), EN);
		const text = fold?.items[0]?.components[0]?.content ?? "";
		expect(text).toContain("Item 0");
		expect(text.length).toBeGreaterThan(1100);
		expect(renderedText(release(`## Changed\n${long.join("\n")}`), EN).length).toBeLessThanOrEqual(
			3800,
		);
	});

	it("neutralizes the folded notes like the visible ones", () => {
		const padding = Array.from({ length: 12 }, (_, i) => `- Item ${i} ${"detail ".repeat(12)}`);
		const body = [...padding.slice(0, 11), "- <@&123456789012345678> everyone", padding[11]];
		const [fold] = folds(release(body.join("\n")), EN);
		const text = fold?.items[0]?.components[0]?.content ?? "";
		expect(text).toContain("everyone");
		expect(text).not.toMatch(/(?<!\\)<@&123/);
	});
});

describe("pull request rendering", () => {
	it("keeps a branch name with a backtick inside its code span", () => {
		// Git allows a backtick in a ref name, and a fork's author picks their own.
		const text = renderedText(
			build("pull_request", {
				action: "opened",
				number: 7,
				repository,
				sender,
				pull_request: {
					number: 7,
					title: "Fix",
					html_url: "https://github.com/acme/app/pull/7",
					user: sender,
					head: { ref: "fix` <@&123456789012345678> `x" },
					base: { ref: "main" },
				},
			}),
			EN,
		);
		expect(text).not.toContain("fix` <@&");
		expect(text).toContain("`fixʼ <@&123456789012345678> ʼx`");
	});
});

describe("state translation", () => {
	it("translates CI conclusions inside titles", () => {
		const template = build("workflow_job", {
			action: "completed",
			repository,
			sender,
			workflow_job: {
				html_url: "https://github.com/acme/app/actions/runs/1/job/2",
				name: "test",
				conclusion: "timed_out",
			},
		});
		expect(resolveText("en", template.title)).toBe("Job timed out");
		expect(resolveText("es", template.title)).toBe("Job tiempo agotado");
	});

	it("still reads well for a state GitHub adds later", () => {
		const template = build("workflow_job", {
			action: "completed",
			repository,
			sender,
			workflow_job: {
				html_url: "https://github.com/acme/app/actions/runs/1/job/2",
				name: "test",
				conclusion: "brand_new_state",
			},
		});
		expect(resolveText("es", template.title)).toBe("Job brand new state");
	});
});

describe("rendered message", () => {
	it("gives the actor's avatar alt text", () => {
		const template = build("push", {
			ref: "refs/heads/main",
			repository,
			sender,
			commits: [{ id: "abc1234", message: "x", url: "https://github.com/acme/app/commit/abc1234" }],
		});
		const json = JSON.stringify(renderTemplate(template, EN).components.map((c) => c.toJSON()));
		expect(json).toContain('"description":"Avatar of octocat"');
	});
});

describe("security alerts", () => {
	const dependabot = (overrides: Record<string, unknown> = {}) => ({
		action: "created",
		repository,
		sender: { login: "dependabot[bot]", type: "Bot" },
		alert: {
			number: 42,
			html_url: "https://github.com/acme/app/security/dependabot/42",
			dependency: { package: { name: "lodash", ecosystem: "npm" }, manifest_path: "package.json" },
			security_advisory: {
				ghsa_id: "GHSA-p6mc-m468-83gw",
				cve_id: "CVE-2020-8203",
				summary: "Prototype pollution in lodash",
				severity: "high",
				cvss_severities: { cvss_v3: { score: 7.4 }, cvss_v4: { score: 0 } },
				epss: [{ percentage: 0.0123, percentile: 0.8 }],
			},
			security_vulnerability: {
				severity: "high",
				vulnerable_version_range: "< 4.17.19",
				first_patched_version: { identifier: "4.17.19" },
			},
			...overrides,
		},
	});

	it("leads with severity, CVSS and EPSS, and says how to fix it", () => {
		const text = renderedText(build("dependabot_alert", dependabot()), EN);
		expect(text).toContain("🟠 **high** · CVSS 7.4 · EPSS 1.2%");
		expect(text).toContain("#42 · Prototype pollution in lodash");
		expect(text).toContain("**Affected:** `< 4.17.19`");
		expect(text).toContain("**Fix:** upgrade to `4.17.19`");
		expect(text).toContain(
			"[GHSA-p6mc-m468-83gw](https://github.com/advisories/GHSA-p6mc-m468-83gw)",
		);
		expect(text).toContain("[CVE-2020-8203](https://nvd.nist.gov/vuln/detail/CVE-2020-8203)");
	});

	it("gives each severity its own colour", () => {
		const accent = (severity: string) =>
			build(
				"dependabot_alert",
				dependabot({ security_vulnerability: { severity }, security_advisory: { severity } }),
			).accent;
		expect(new Set(["critical", "high", "moderate", "low"].map(accent)).size).toBe(4);
	});

	it("says when no patched version exists, in the reader's language", () => {
		const template = build(
			"dependabot_alert",
			dependabot({ security_vulnerability: { severity: "high", first_patched_version: null } }),
		);
		expect(renderedText(template, EN)).toContain("no patched version yet");
		expect(renderedText(template, ES)).toContain("aún no hay versión corregida");
	});

	it("does not link an advisory id that is not one", () => {
		const text = renderedText(
			build(
				"dependabot_alert",
				dependabot({ security_advisory: { severity: "low", ghsa_id: "GHSA-evil](https://x" } }),
			),
			EN,
		);
		expect(text).not.toContain("https://x");
	});

	it("keeps the severity visible in compact mode", () => {
		const text = renderedText(build("dependabot_alert", dependabot()), { ...EN, mode: "compact" });
		expect(text).toContain("🟠 **high**");
	});

	it("flags a leaked secret that still works, and never shows the secret itself", () => {
		const text = renderedText(
			build("secret_scanning_alert", {
				action: "created",
				repository,
				sender,
				alert: {
					number: 7,
					html_url: "https://github.com/acme/app/security/secret-scanning/7",
					secret_type_display_name: "GitHub Personal Access Token",
					secret: "ghp_ThisMustNeverReachDiscord0000000000",
					validity: "active",
					publicly_leaked: true,
				},
			}),
			EN,
		);
		expect(text).toContain("still valid");
		expect(text).toContain("also found in public sources");
		expect(text).not.toContain("ghp_ThisMustNeverReachDiscord");
	});

	it("points a code scanning alert at the exact line", () => {
		const template = build("code_scanning_alert", {
			action: "created",
			repository,
			sender,
			ref: "refs/heads/main",
			alert: {
				number: 3,
				html_url: "https://github.com/acme/app/security/code-scanning/3",
				tool: { name: "CodeQL" },
				rule: {
					id: "js/xss",
					description: "Cross-site scripting",
					security_severity_level: "critical",
				},
				most_recent_instance: {
					commit_sha: "abc123",
					message: { text: "User input flows into innerHTML." },
					location: { path: "src/view.ts", start_line: 12 },
				},
			},
		});
		const text = renderedText(template, EN);
		expect(text).toContain("🔴 **critical**");
		expect(text).toContain("`src/view.ts:12`");
		expect(text).toContain("> User input flows into innerHTML.");
		expect(template.links?.map((link) => link.url)).toContain(
			"https://github.com/acme/app/blob/abc123/src/view.ts#L12",
		);
	});
});

describe("Discord limits", () => {
	/** Discord counts nested components too; every object carrying a numeric `type` is one. */
	function measure(components: { toJSON(): unknown }[]) {
		let count = 0;
		let chars = 0;
		let widestContainer = 0;
		const walk = (node: unknown) => {
			if (Array.isArray(node)) return node.forEach(walk);
			if (!node || typeof node !== "object") return;
			const record = node as Record<string, unknown>;
			if (typeof record.type === "number") count += 1;
			if (typeof record.content === "string") chars += record.content.length;
			if (record.type === 17 && Array.isArray(record.components)) {
				widestContainer = Math.max(widestContainer, record.components.length);
			}
			Object.values(record).forEach(walk);
		};
		walk(components.map((component) => component.toJSON()));
		return { count, chars, widestContainer };
	}

	const actor = { login: "ada", avatarUrl: "https://avatars.githubusercontent.com/u/1" };

	it("keeps every sample event within the per-message limits, in every mode and language", () => {
		for (const event of EVENT_TYPES) {
			for (const mode of DISPLAY_MODES) {
				for (const locale of ["en", "es"] as const) {
					const template = sampleTemplate(event, "acme/app", "https://github.com/acme/app", actor);
					const { count, chars, widestContainer } = measure(
						renderTemplate(template, { theme: "default", mode, locale }).components,
					);
					const where = `${event} ${mode} ${locale}`;
					expect(count, where).toBeLessThanOrEqual(40);
					expect(chars, where).toBeLessThanOrEqual(4000);
					expect(widestContainer, where).toBeLessThanOrEqual(10);
				}
			}
		}
	});

	it("fits the two-event style preview in one reply", () => {
		const components = ["pull_request", "workflow_run"].flatMap(
			(event) =>
				renderTemplate(
					sampleTemplate(event as "pull_request", "acme/app", "https://github.com/acme/app", actor),
					{ theme: "catppuccin", mode: "detailed", locale: "es" },
				).components,
		);
		const { count, chars } = measure(components);
		expect(count).toBeLessThanOrEqual(39);
		expect(chars).toBeLessThanOrEqual(3700);
	});
});
