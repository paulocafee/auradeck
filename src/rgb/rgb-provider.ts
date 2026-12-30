import type { RgbColor } from "../utils/color.js";

/**
 * A replaceable RGB backend.
 */
export interface RgbProvider {
	/**
	 * Identifies whether the provider controls hardware or only simulates output.
	 */
	readonly simulated: boolean;

	/**
	 * Reads the last confirmed color.
	 */
	getColor(): Promise<RgbColor>;

	/**
	 * Applies a color to the provider.
	 * @param color Requested color.
	 * @returns Confirmed color.
	 */
	setColor(color: RgbColor): Promise<RgbColor>;
}
