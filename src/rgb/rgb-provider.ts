import type { RgbColor } from "../utils/color.js";

export type AsusCategory = "Dram" | "Motherboard_LED_Strip" | "Motherboard" | "VGA";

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

/**
 * A backend that controls hardware and therefore needs an explicit session.
 */
export interface RealRgbProvider extends RgbProvider {
	connect(): Promise<void>;
	setCategoryColor(category: AsusCategory, color: RgbColor): Promise<void>;
}
