import { hsvToRgb, rgbToHex, rgbToHsv, type HsvColor, type RgbColor } from "../utils/color.js";
import type { RgbProvider } from "../rgb/rgb-provider.js";

/**
 * Current RGB state exposed to actions.
 */
export type RgbSnapshot = {
	readonly hex: string;
	readonly hsv: HsvColor;
	readonly rgb: RgbColor;
	readonly simulated: boolean;
};

/**
 * Coordinates color transformations and provider access.
 */
export class RgbController {
	public constructor(private readonly provider: RgbProvider) {}

	/**
	 * Applies an HSV color to the active provider.
	 * @param color HSV value to apply.
	 * @returns Confirmed provider snapshot.
	 */
	public async applyHsv(color: HsvColor): Promise<RgbSnapshot> {
		return this.applyRgb(hsvToRgb(color));
	}

	/**
	 * Applies an RGB color to the active provider.
	 * @param color RGB value to apply.
	 * @returns Confirmed provider snapshot.
	 */
	public async applyRgb(color: RgbColor): Promise<RgbSnapshot> {
		const confirmed = await this.provider.setColor(color);

		return {
			hex: rgbToHex(confirmed),
			hsv: rgbToHsv(confirmed),
			rgb: confirmed,
			simulated: this.provider.simulated,
		};
	}

	/**
	 * Reads the color currently confirmed by the active provider.
	 * @returns Confirmed provider snapshot.
	 */
	public async read(): Promise<RgbSnapshot> {
		const rgb = await this.provider.getColor();

		return {
			hex: rgbToHex(rgb),
			hsv: rgbToHsv(rgb),
			rgb,
			simulated: this.provider.simulated,
		};
	}
}
