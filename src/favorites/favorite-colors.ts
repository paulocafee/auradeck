import { hexToRgb, type RgbColor } from "../utils/color.js";

/**
 * A named starter color for the AuraDeck action.
 */
export type FavoriteColor = {
	readonly color: RgbColor;
	readonly name: string;
};

const FAVORITE_DEFINITIONS = [
	["Red", "#FF0000"],
	["Green", "#00FF00"],
	["Blue", "#0000FF"],
	["Cyan", "#00FFFF"],
	["Pink", "#FF0080"],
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
