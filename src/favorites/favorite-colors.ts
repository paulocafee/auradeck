import { hexToRgb, type RgbColor } from "../utils/color.js";

/**
 * A named starter color for the AuraDeck action.
 */
export type FavoriteColor = {
	readonly color: RgbColor;
	readonly name: string;
};

const FAVORITE_DEFINITIONS = [
	["Aura", "#7C3AED"],
	["Cyan", "#22D3EE"],
	["Sunset", "#F97316"],
	["Rose", "#FB7185"],
] as const;

/**
 * Starter favorite colors bundled with the plugin.
 */
export const FAVORITE_COLORS: readonly FavoriteColor[] = FAVORITE_DEFINITIONS.map(
	([name, color]) => ({
		name,
		color: hexToRgb(color),
	}),
);
