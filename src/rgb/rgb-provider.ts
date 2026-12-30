import type { RgbColor } from "../utils/color.js";

export type AsusCategory = "Dram" | "Motherboard_LED_Strip" | "Motherboard" | "VGA";

/**
 * How control was obtained: a new session, or one already open in the service and proven usable.
 */
export type Acquisition = "new" | "resumed";

/**
 * A replaceable RGB backend. The active provider is chosen once, at startup.
 */
export interface RgbProvider {
	/**
	 * Whether the provider only simulates output.
	 */
	readonly simulated: boolean;

	/**
	 * Acquires control.
	 * @param color Current color, used to verify a session that was already open.
	 */
	connect(color: RgbColor): Promise<Acquisition>;

	/**
	 * Sends a color to a single category.
	 */
	setCategoryColor(category: AsusCategory, color: RgbColor): Promise<void>;

	/**
	 * Sends a color to every normal target.
	 */
	setColor(color: RgbColor): Promise<void>;
}
