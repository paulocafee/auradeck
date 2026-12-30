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

// Names of the same starter colors in version 1.0.0, which was in Portuguese.
const FORMER_NAMES: Readonly<Record<string, string>> = {
	"#FF0000": "Vermelho",
	"#00FF00": "Verde",
	"#0000FF": "Azul",
	"#00FFFF": "Ciano",
	"#FF0080": "Rosa",
};

/**
 * Gives the starter colors their current names. Names chosen by the user stay as they are.
 * @param stored Favorites saved by version 1.1 or earlier.
 * @returns The same list, renamed where needed.
 */
export function renameStarters(stored: unknown): unknown {
	return !Array.isArray(stored) ? stored : stored.map((entry: unknown) => {
		if (typeof entry !== "object" || entry === null || !("hex" in entry) || !("name" in entry)) return entry;
		const starter = FAVORITE_DEFINITIONS.find(([, hex]) => hex === entry.hex);
		return starter && entry.name === FORMER_NAMES[starter[1]] ? { ...entry, name: starter[0] } : entry;
	});
}
