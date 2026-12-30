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
	 * Sends a color to every component in one command.
	 * @param color Color to send.
	 * @param quiet Whether to log only failures.
	 */
	setColor(color: RgbColor, quiet?: boolean): Promise<void>;
}
