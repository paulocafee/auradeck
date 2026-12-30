import { describe, expect, it, vi } from "vitest";

import { SettingsStore } from "../src/controllers/settings-store.js";

describe("SettingsStore", () => {
	it("merges concurrent updates with the stored values", async () => {
		const write = vi.fn(async () => {});
		const store = new SettingsStore(async () => ({ favorites: ["a"], other: 1 }), write);
		await Promise.all([store.update({ color: "x" }), store.update({ favorites: ["b"] })]);
		expect(write).toHaveBeenLastCalledWith({ color: "x", favorites: ["b"], other: 1 });
	});

	it("writes nothing until the stored values can be read", async () => {
		const write = vi.fn(async () => {});
		const read = vi.fn(async () => ({ favorites: ["a"] })).mockRejectedValueOnce(new Error("offline"));
		const store = new SettingsStore(read, write);
		await expect(store.update({ color: "x" })).rejects.toThrow("offline");
		expect(write).not.toHaveBeenCalled();
		await store.update({ color: "x" });
		expect(write).toHaveBeenCalledWith({ favorites: ["a"], color: "x" });
	});
});
