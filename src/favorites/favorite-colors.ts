import { hexToRgb, type RgbColor } from "../utils/color.js";

/**
 * A named starter color for the AuraDeck action.
 */
export type FavoriteColor = {
	readonly color: RgbColor;
	readonly name: string;
};

const FAVORITE_DEFINITIONS = [
	["Vermelho", "#FF0000"],
	["Verde", "#00FF00"],
	["Azul", "#0000FF"],
	["Ciano", "#00FFFF"],
	["Rosa", "#FF0080"],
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
