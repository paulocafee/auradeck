import { describe, expect, it } from "vitest";

import { hexToRgb, hsvToHex, hsvToRgb, rgbToHex, rgbToHsv } from "../src/utils/color.js";

describe("color conversions", () => {
	it("round-trips primary and mixed colors", () => {
		expect(rgbToHex(hexToRgb("#7c3aed"))).toBe("#7C3AED");
		expect(hsvToHex({ hue: 0, saturation: 100, value: 100 })).toBe("#FF0000");
		expect(hsvToHex({ hue: 120, saturation: 100, value: 100 })).toBe("#00FF00");
		expect(hsvToHex({ hue: 240, saturation: 100, value: 100 })).toBe("#0000FF");
		expect(hsvToHex({ hue: -120, saturation: 100, value: 100 })).toBe("#0000FF");
	});

	it("handles grayscale and wraps hue", () => {
		expect(hsvToRgb({ hue: 360, saturation: 0, value: 50 })).toEqual({
			red: 128,
			green: 128,
			blue: 128,
		});
		expect(rgbToHsv({ red: 255, green: 255, blue: 255 })).toEqual({
			hue: 0,
			saturation: 0,
			value: 100,
		});
	});

	it("rejects invalid colors", () => {
		expect(() => hexToRgb("#abc")).toThrow(TypeError);
		expect(() => hsvToRgb({ hue: 0, saturation: 101, value: 50 })).toThrow(RangeError);
		expect(() => rgbToHex({ red: -1, green: 0, blue: 0 })).toThrow(RangeError);
	});
});
