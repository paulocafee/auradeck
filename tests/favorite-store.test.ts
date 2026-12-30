import { describe, expect, it, vi } from "vitest";

import { FavoriteStore } from "../src/favorites/favorite-store.js";

describe("FavoriteStore", () => {
	it("saves named favorites without duplicates and persists them", async () => {
		const persist = vi.fn(async () => {});
		const store = new FavoriteStore(persist);

		expect(await store.add("#FF6400", "Laranja")).toBe(true);
		expect(await store.add("#ff6400")).toBe(false);
		expect(store.current.name).toBe("Laranja");
		expect(persist.mock.calls[0]![0].at(-1)).toEqual({ hex: "#FF6400", name: "Laranja" });
		const restored = new FavoriteStore();
		restored.load(persist.mock.calls[0]![0]);
		expect(restored.all.at(-1)?.name).toBe("Laranja");
		expect(await store.remove("#FF6400")).toBe(true);

		expect(persist).toHaveBeenCalledTimes(2);
		expect(persist).toHaveBeenLastCalledWith([
			{ hex: "#7C3AED", name: "Aura" }, { hex: "#22D3EE", name: "Cyan" },
			{ hex: "#F97316", name: "Sunset" }, { hex: "#FB7185", name: "Rose" },
		]);
	});

	it("wraps in both directions", () => {
		const store = new FavoriteStore();

		expect(store.move(-1).name).toBe("Rose");
		expect(store.move(2).name).toBe("Cyan");
	});

	it("restores valid stored colors only and never empties the list", async () => {
		const store = new FavoriteStore();
		store.load(undefined);
		store.load(["nope", 3]);
		expect(store.all).toHaveLength(4);

		store.load(["#000000", "bad"]);

		expect(store.all.map((item) => item.name)).toEqual(["#000000"]);
		expect(await store.remove("#000000")).toBe(false);
	});

	it("does not claim a save when persistence fails and serializes simultaneous saves", async () => {
		const persist = vi.fn().mockRejectedValueOnce(new Error("disco")).mockResolvedValue(undefined);
		const store = new FavoriteStore(persist);
		await expect(store.add("#123456", "Teste")).rejects.toThrow("disco");
		expect(store.all).toHaveLength(4);
		expect(await Promise.all([store.add("#123456", "Teste"), store.add("#123456", "Outro")])).toEqual([true, false]);
		expect(store.current.name).toBe("Teste");
		expect(persist).toHaveBeenCalledTimes(2);
	});
});
