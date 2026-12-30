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

/**
 * Selects the favorite following the supplied index.
 * @param index Current favorite index.
 * @returns The next favorite and its index.
 */
export function nextFavorite(index: number): { favorite: FavoriteColor; index: number } {
	if (!Number.isInteger(index)) {
		throw new TypeError("Favorite index must be an integer.");
	}

	const nextIndex = (index + 1) % FAVORITE_COLORS.length;
	const favorite = FAVORITE_COLORS[nextIndex];
	if (favorite === undefined) {
		throw new Error("No favorite colors are configured.");
	}

	return { favorite, index: nextIndex };
}
