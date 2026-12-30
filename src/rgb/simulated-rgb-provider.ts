import { rgbToHex, type RgbColor } from "../utils/color.js";
import type { Acquisition, AsusCategory, RgbProvider } from "./rgb-provider.js";

/**
 * In-memory provider for development, enabled only by AURADECK_PROVIDER=simulation.
 */
export class SimulatedRgbProvider implements RgbProvider {
	public color: RgbColor | undefined;
	public readonly simulated = true;

	public async connect(): Promise<Acquisition> {
		return "new";
	}

	public async setCategoryColor(_category: AsusCategory, color: RgbColor): Promise<void> {
		rgbToHex(color);
	}

	public async setColor(color: RgbColor): Promise<void> {
		rgbToHex(color);
		this.color = { ...color };
	}
}
