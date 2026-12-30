import { describe, expect, it } from "vitest";

import { SimulatedRgbProvider } from "../src/rgb/simulated-rgb-provider.js";

describe("SimulatedRgbProvider", () => {
	it("stores confirmed colors without sharing mutable references", async () => {
		const provider = new SimulatedRgbProvider();
		const input = { red: 10, green: 20, blue: 30 };

		const confirmed = await provider.setColor(input);
		input.red = 200;

		expect(provider.simulated).toBe(true);
		expect(confirmed).toEqual({ red: 10, green: 20, blue: 30 });
		expect(await provider.getColor()).toEqual({ red: 10, green: 20, blue: 30 });
	});

	it("rejects out-of-range channels", async () => {
		const provider = new SimulatedRgbProvider();
		await expect(provider.setColor({ red: 256, green: 0, blue: 0 })).rejects.toThrow(RangeError);
	});
});
