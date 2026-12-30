import { describe, expect, it, vi } from "vitest";

import { renameStarters } from "../src/favorites/favorite-colors.js";
import { FavoriteStore } from "../src/favorites/favorite-store.js";

describe("FavoriteStore", () => {
	it("saves named favorites without duplicates and persists them", async () => {
		const persist = vi.fn(async () => {});
		const store = new FavoriteStore(persist);

		expect(await store.add("#FF6400", "Laranja")).toBe("saved");
		expect(await store.add("#ff6400")).toBe("exists");
		expect(store.current.name).toBe("Laranja");
		expect(persist.mock.calls[0]![0].at(-1)).toEqual({ hex: "#FF6400", name: "Laranja" });
		const restored = new FavoriteStore();
		restored.load(persist.mock.calls[0]![0]);
		expect(restored.all.at(-1)?.name).toBe("Laranja");
		expect(await store.remove("#FF6400")).toBe(true);

		expect(persist).toHaveBeenCalledTimes(2);
		expect(persist).toHaveBeenLastCalledWith([
			{ hex: "#FF0000", name: "Red" }, { hex: "#00FF00", name: "Green" }, { hex: "#0000FF", name: "Blue" },
			{ hex: "#00FFFF", name: "Cyan" }, { hex: "#FF0080", name: "Pink" },
		]);
	});

	it("translates only starter colors that still have their original name", () => {
		expect(renameStarters([
			{ hex: "#FF0000", name: "Vermelho" }, { hex: "#0000FF", name: "Quarto" },
			{ hex: "#123456", name: "Azul" }, { hex: "#0080FF", name: "#0080FF" }, "#00FF00",
		])).toEqual([
			{ hex: "#FF0000", name: "Red" }, { hex: "#0000FF", name: "Quarto" },
			{ hex: "#123456", name: "Azul" }, { hex: "#0080FF", name: "#0080FF" }, "#00FF00",
		]);
		expect(renameStarters(undefined)).toBeUndefined();
	});

	it("wraps in both directions", () => {
		const store = new FavoriteStore();

		expect(store.move(-1).name).toBe("Pink");
		expect(store.move(2).name).toBe("Green");
	});

	it("restores valid stored colors only and never empties the list", async () => {
		const store = new FavoriteStore();
		store.load(undefined);
		store.load(["nope", 3]);
		expect(store.all).toHaveLength(5);

		store.load(["#000000", "bad"]);

		expect(store.all.map((item) => item.name)).toEqual(["#000000"]);
		expect(await store.remove("#000000")).toBe(false);
	});

	it("does not claim a save when persistence fails and serializes simultaneous saves", async () => {
		const persist = vi.fn().mockRejectedValueOnce(new Error("disco")).mockResolvedValue(undefined);
		const store = new FavoriteStore(persist);
		await expect(store.add("#123456", "Teste")).rejects.toThrow("disco");
		expect(store.all).toHaveLength(5);
		expect(await Promise.all([store.add("#123456", "Teste"), store.add("#123456", "Outro")])).toEqual(["saved", "renamed"]);
		expect(store.current.name).toBe("Outro");
		expect(persist).toHaveBeenCalledTimes(3);
	});

	it("loads the stored list before an early save", async () => {
		const persist = vi.fn(async () => {});
		const store = new FavoriteStore(persist);
		let load!: (value: unknown) => void;
		const restoring = store.restore(new Promise((resolve) => { load = resolve; }));
		const saving = store.add("#123456", "Cedo");
		load([{ hex: "#000001", name: "Antigo" }]);
		await Promise.all([restoring, saving]);
		expect(persist).toHaveBeenCalledWith([{ hex: "#000001", name: "Antigo" }, { hex: "#123456", name: "Cedo" }]);
	});

	it("keeps the selected favorite when an earlier one is removed", async () => {
		const store = new FavoriteStore();
		store.move(2);
		await store.remove("#FF0000");
		expect(store.current.name).toBe("Blue");
	});
});
