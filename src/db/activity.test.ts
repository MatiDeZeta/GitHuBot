import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_ENABLED_EVENTS } from "../config/events.js";
import { encryptSecret, parseMasterKey } from "../crypto/secrets.js";
import { createDb, type DbHandle, migrate } from "./index.js";
import type { DeliveryOutcome } from "./types.js";

describe("delivery activity", () => {
	let dir: string;
	let db: DbHandle;

	beforeEach(async () => {
		dir = mkdtempSync(join(tmpdir(), "githubot-activity-"));
		const url = `file:${join(dir, "test.db")}`;
		await migrate(url);
		db = createDb(url);
		const key = parseMasterKey(randomBytes(32).toString("hex"));
		await db.repository.ensureGuild("g1");
		for (const repo of ["one", "two"]) {
			await db.repository.addRepo({
				guildId: "g1",
				owner: "acme",
				repo,
				channelId: "c1",
				trackingId: `track-${repo}`,
				encryptedSecret: encryptSecret("s", key),
				enabledEvents: [...DEFAULT_ENABLED_EVENTS],
			});
		}
	});

	afterEach(async () => {
		await db.close();
		rmSync(dir, { recursive: true, force: true });
	});

	let sequence = 0;
	const log = (trackingId: string, outcome: DeliveryOutcome, daysAgo = 0) => {
		const deliveryId = `d${sequence++}`;
		return db.repository
			.recordDeliveryLog({
				trackingId,
				deliveryId,
				event: "push",
				action: null,
				outcome,
				detail: null,
			})
			.then(() => {
				if (daysAgo === 0) return;
				const raw = new Database(join(dir, "test.db"));
				raw
					.prepare("UPDATE delivery_log SET created_at = ? WHERE delivery_id = ?")
					.run(Date.now() - daysAgo * 86_400_000, deliveryId);
				raw.close();
			});
	};
	const NOTHING = { posted: 0, skipped: 0, failed: 0, ping: 0 };

	it("returns one entry per day, oldest first, split by what became of it", async () => {
		await log("track-one", "delivered");
		await log("track-one", "delivered");
		await log("track-one", "failed");
		await log("track-one", "bad_channel");
		await log("track-one", "ping");
		await log("track-one", "delivered", 2);
		for (const outcome of [
			"filtered",
			"disabled",
			"paused",
			"no_message",
			"unsupported",
		] as const) {
			await log("track-two", outcome);
		}

		const days = await db.repository.outcomesByDay(["track-one", "track-two"], 7);
		expect(days.get("track-one")).toEqual([
			NOTHING,
			NOTHING,
			NOTHING,
			NOTHING,
			{ ...NOTHING, posted: 1 },
			NOTHING,
			{ posted: 2, skipped: 0, failed: 2, ping: 1 },
		]);
		expect(days.get("track-two")?.at(-1)).toEqual({ ...NOTHING, skipped: 5 });
	});

	it("leaves out days before the first one asked for", async () => {
		await log("track-one", "delivered", 7);
		const days = await db.repository.outcomesByDay(["track-one"], 7);
		expect(days.get("track-one")).toEqual(Array.from({ length: 7 }, () => NOTHING));
	});

	it("counts a failure even though its delivery may be sent again", async () => {
		// The ledger forgets a failed delivery so "Redeliver" works; the chart used to
		// be drawn from it and so never showed one.
		await db.repository.tryRecordDelivery("gone", "track-one");
		await db.repository.releaseDelivery("gone");
		await log("track-one", "failed");
		const days = await db.repository.outcomesByDay(["track-one"], 7);
		expect(days.get("track-one")?.at(-1)?.failed).toBe(1);
	});

	it("returns nothing for no repositories or no days", async () => {
		expect((await db.repository.outcomesByDay([], 7)).size).toBe(0);
		expect((await db.repository.outcomesByDay(["track-one"], 0)).size).toBe(0);
	});
});
