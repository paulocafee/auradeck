import { rgbToHex, type RgbColor } from "../utils/color.js";
import type { RgbProvider } from "./rgb-provider.js";

/**
 * In-memory RGB provider for development without hardware access.
 */
export class SimulatedRgbProvider implements RgbProvider {
	public readonly simulated = true;
	private color: RgbColor;

	public constructor(initialColor: RgbColor = { red: 124, green: 58, blue: 237 }) {
		rgbToHex(initialColor);
		this.color = { ...initialColor };
	}

	public async getColor(): Promise<RgbColor> {
		return { ...this.color };
	}

	public async setColor(color: RgbColor): Promise<RgbColor> {
		rgbToHex(color);
		this.color = { ...color };
		return { ...this.color };
	}
}
