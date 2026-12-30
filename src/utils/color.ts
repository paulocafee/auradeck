/**
 * An RGB color whose channels are integer values from 0 to 255.
 */
export type RgbColor = {
	readonly blue: number;
	readonly green: number;
	readonly red: number;
};

/**
 * An HSV color. Hue is measured in degrees and saturation/value as percentages.
 */
export type HsvColor = {
	readonly hue: number;
	readonly saturation: number;
	readonly value: number;
};

const HEX_PATTERN = /^#[\da-f]{6}$/i;

function assertFiniteInRange(value: number, minimum: number, maximum: number, label: string): void {
	if (!Number.isFinite(value) || value < minimum || value > maximum) {
		throw new RangeError(`${label} must be between ${minimum} and ${maximum}.`);
	}
}

function assertRgbColor(color: RgbColor): void {
	assertFiniteInRange(color.red, 0, 255, "Red");
	assertFiniteInRange(color.green, 0, 255, "Green");
	assertFiniteInRange(color.blue, 0, 255, "Blue");
}

function normalizeHue(hue: number): number {
	if (!Number.isFinite(hue)) {
		throw new RangeError("Hue must be finite.");
	}

	return ((hue % 360) + 360) % 360;
}

/**
 * Converts an HSV color to RGB.
 * @param color HSV color.
 * @returns RGB color.
 */
export function hsvToRgb(color: HsvColor): RgbColor {
	assertFiniteInRange(color.saturation, 0, 100, "Saturation");
	assertFiniteInRange(color.value, 0, 100, "Value");

	const hue = normalizeHue(color.hue);
	const saturation = color.saturation / 100;
	const value = color.value / 100;
	const chroma = value * saturation;
	const section = hue / 60;
	const secondary = chroma * (1 - Math.abs((section % 2) - 1));
	const offset = value - chroma;

	let red = 0;
	let green = 0;
	let blue = 0;

	if (section < 1) {
		red = chroma;
		green = secondary;
	} else if (section < 2) {
		red = secondary;
		green = chroma;
	} else if (section < 3) {
		green = chroma;
		blue = secondary;
	} else if (section < 4) {
		green = secondary;
		blue = chroma;
	} else if (section < 5) {
		red = secondary;
		blue = chroma;
	} else {
		red = chroma;
		blue = secondary;
	}

	return {
		red: Math.round((red + offset) * 255),
		green: Math.round((green + offset) * 255),
		blue: Math.round((blue + offset) * 255),
	};
}

/**
 * Converts an RGB color to HSV.
 * @param color RGB color.
 * @returns HSV color.
 */
export function rgbToHsv(color: RgbColor): HsvColor {
	assertRgbColor(color);

	const red = color.red / 255;
	const green = color.green / 255;
	const blue = color.blue / 255;
	const maximum = Math.max(red, green, blue);
	const minimum = Math.min(red, green, blue);
	const difference = maximum - minimum;

	let hue = 0;
	if (difference !== 0) {
		if (maximum === red) {
			hue = 60 * (((green - blue) / difference) % 6);
		} else if (maximum === green) {
			hue = 60 * ((blue - red) / difference + 2);
		} else {
			hue = 60 * ((red - green) / difference + 4);
		}
	}

	return {
		hue: normalizeHue(hue),
		saturation: maximum === 0 ? 0 : (difference / maximum) * 100,
		value: maximum * 100,
	};
}

/**
 * Converts an RGB color to its canonical hexadecimal representation.
 * @param color RGB color.
 * @returns Six-digit hexadecimal color.
 */
export function rgbToHex(color: RgbColor): string {
	assertRgbColor(color);

	const channelToHex = (channel: number): string =>
		Math.round(channel).toString(16).padStart(2, "0").toUpperCase();

	return `#${channelToHex(color.red)}${channelToHex(color.green)}${channelToHex(color.blue)}`;
}

/**
 * Parses a six-digit hexadecimal color.
 * @param value Hexadecimal color such as `#7C3AED`.
 * @returns RGB color.
 */
export function hexToRgb(value: string): RgbColor {
	if (!HEX_PATTERN.test(value)) {
		throw new TypeError("Hex color must use the #RRGGBB format.");
	}

	return {
		red: Number.parseInt(value.slice(1, 3), 16),
		green: Number.parseInt(value.slice(3, 5), 16),
		blue: Number.parseInt(value.slice(5, 7), 16),
	};
}

/**
 * Converts HSV directly to a six-digit hexadecimal color.
 * @param color HSV color.
 * @returns Six-digit hexadecimal color.
 */
export function hsvToHex(color: HsvColor): string {
	return rgbToHex(hsvToRgb(color));
}
