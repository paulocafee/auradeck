import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ColorFile } from "../src/controllers/color-file.js";
import { RgbController } from "../src/controllers/rgb-controller.js";

const RED = { red: 255, green: 0, blue: 0 };

describe("color file", () => {
	let folder: string;
	beforeEach(async () => {
		folder = await mkdtemp(join(tmpdir(), "auradeck-"));
	});
	afterEach(() => rm(folder, { force: true, recursive: true }));

	it("creates the folder and leaves only the newest color", async () => {
		const path = join(folder, "AuraDeck", "current-color.json");
		const file = new ColorFile(path, undefined, 0);
		void file.publish(RED);
		void file.publish({ red: 0, green: 255, blue: 0 });
		await file.publish({ red: 0, green: 128, blue: 255 });
		expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ version: 1, hex: "#0080FF", red: 0, green: 128, blue: 255 });
		expect(await readdir(join(folder, "AuraDeck"))).toEqual(["current-color.json"]);
	});

	it("reports a failure without rejecting", async () => {
		await writeFile(join(folder, "blocked"), "");
		const onError = vi.fn();
		await new ColorFile(join(folder, "blocked", "color.json"), onError, 0).publish(RED);
		expect(onError).toHaveBeenCalledOnce();
	});

	it("receives only accepted colors, including repeated ones", async () => {
		const onAccepted = vi.fn();
		const setColor = vi.fn(async () => {});
		const rgb = new RgbController({ simulated: false, connect: async (): Promise<"new"> => "new", setCategoryColor: async (): Promise<void> => {}, setColor }, { minIntervalMs: 0, onAccepted });
		await rgb.applyRgb(RED);
		expect(onAccepted).not.toHaveBeenCalled();
		await rgb.connect();
		await rgb.apply();
		expect(onAccepted.mock.calls).toEqual([[RED], [RED]]);
		setColor.mockRejectedValueOnce(new Error("falhou"));
		await rgb.applyRgb({ red: 0, green: 0, blue: 255 });
		expect(onAccepted).toHaveBeenCalledTimes(2);
	});
});
