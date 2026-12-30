import type { ConnectionState, RgbSnapshot } from "../controllers/rgb-controller.js";
import { hexToRgb, type HsvColor, hsvToHex, type RgbColor, rgbToHex } from "../utils/color.js";

const FONT = 'font-family="Segoe UI, Arial, sans-serif"';
const BLACK: RgbColor = { red: 14, green: 14, blue: 18 };
const WHITE: RgbColor = { red: 255, green: 255, blue: 255 };
const PENDING = "#FFC933";
const FAILED = "#FF6B6B";
const APPLIED = "#5CF29A";
const NEUTRAL = "#D5D5DE";

// The Windows approval can open behind other windows, so the deck points to it.
const CONFIRM = "CONFIRM ON PC";

const PROBLEMS: Partial<Record<ConnectionState, string>> = {
	acquisitionError: "ASUS ERROR",
	communicationError: "CONNECTION ERROR",
	connecting: "CONNECTING…",
	serviceUnavailable: "SERVICE STOPPED",
	unknown: "NO RESPONSE",
};

export type Status = { readonly color: string; readonly text: string };

/** Values for the items of layouts/dial.json. A type alias, as the SDK needs an index signature. */
export type Feedback = {
	icon: string;
	indicator: { bar_bg_c: string; value: number };
	/** Not named `title`: Stream Deck controls that item and would hide it. */
	label: { color: string; value: string };
	value: { color: string; value: string };
};

export type DialView = {
	readonly channel: keyof HsvColor;
	readonly label: string;
	readonly snapshot: RgbSnapshot;
};

export type FavoriteView = {
	readonly hexes: readonly string[];
	readonly index: number;
	readonly name: string;
	readonly status: Status;
};

export type KeyView = {
	readonly active?: boolean;
	readonly caption: string;
	readonly hex: string;
	readonly icon: "check" | "drop" | "plus" | "star";
	readonly status?: Status | undefined;
};

function mix(from: RgbColor, to: RgbColor, amount: number): string {
	const blend = (a: number, b: number): number => Math.round(a + (b - a) * amount);
	return rgbToHex({ red: blend(from.red, to.red), green: blend(from.green, to.green), blue: blend(from.blue, to.blue) });
}

function escape(text: string): string {
	return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function shorten(text: string, length: number): string {
	const characters = [...text];
	return characters.length > length ? `${characters.slice(0, length - 1).join("")}…` : text;
}

function text(content: string, x: number, y: number, size: number, fill: string, { anchor = "start", weight = 700 } = {}): string {
	return `<text x="${x}" y="${y}" ${FONT} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escape(content)}</text>`;
}

function gradient(id: string, colors: readonly string[], vertical = false): string {
	const stops = colors.map((color, index) => `<stop offset="${index / (colors.length - 1)}" stop-color="${color}"/>`).join("");
	return `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops}</linearGradient>`;
}

function svg(width: number, height: number, defs: string, body: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs>${body}</svg>`;
}

/**
 * Chooses black or white text for a background.
 * @param hex Background color.
 * @returns The most readable text color.
 */
export function contrast(hex: string): string {
	const linear = (channel: number): number => (channel / 255) ** 2.2;
	const { blue, green, red } = hexToRgb(hex);
	return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue) > 0.3 ? "#101014" : "#FFFFFF";
}

/**
 * Describes a connection that needs attention. Being disconnected does not: any press connects.
 * @param snapshot Shared state.
 * @returns Text and color, or undefined when nothing is wrong.
 */
export function describeProblem(snapshot: RgbSnapshot): Status | undefined {
	const { restarting, simulated, state, stuck } = snapshot;
	if (restarting) return { color: PENDING, text: CONFIRM };
	if (stuck) return { color: FAILED, text: "RESTART SERVICE" };
	const problem = simulated ? undefined : PROBLEMS[state];
	return problem === undefined ? undefined : { color: state === "connecting" ? PENDING : FAILED, text: problem };
}

/**
 * Describes one color in relation to the devices.
 * @param snapshot Shared state.
 * @param hex Color being shown.
 * @returns Text and color.
 */
export function describeColor(snapshot: RgbSnapshot, hex: string): Status {
	const problem = describeProblem(snapshot);
	if (problem) return problem;
	if (hex !== snapshot.targetHex) return { color: PENDING, text: "PRESS TO APPLY" };
	if (snapshot.simulated) return { color: NEUTRAL, text: "SIMULATION" };
	if (snapshot.sending) return { color: NEUTRAL, text: "SENDING…" };
	return isOnDevices(snapshot, hex) ? { color: APPLIED, text: "APPLIED" } : { color: NEUTRAL, text: "PRESS TO APPLY" };
}

/**
 * Whether ASUS accepted this color as the current one, even while the dials preview another.
 * @param snapshot Shared state.
 * @param hex Color to compare.
 * @returns True when it is the last accepted color.
 */
export function isOnDevices(snapshot: RgbSnapshot, hex: string): boolean {
	return snapshot.sentHex === hex;
}

function channelColors(channel: keyof HsvColor, { hue, saturation, value }: HsvColor): string[] {
	switch (channel) {
		case "hue":
			return [0, 60, 120, 180, 240, 300, 360].map((item) => hsvToHex({ hue: item, saturation: 100, value: 100 }));
		case "saturation":
			return [0, 100].map((item) => hsvToHex({ hue, saturation: item, value: Math.max(value, 35) }));
		case "value":
			return [0, 100].map((item) => hsvToHex({ hue, saturation, value: item }));
	}
}

function scale(colors: readonly string[]): string {
	return colors.map((color, index) => `${Number((index / (colors.length - 1)).toFixed(3))}:${color}`).join(",");
}

function point(angle: number, radius: number): string {
	const radians = ((angle - 90) * Math.PI) / 180;
	return `${(56 + radius * Math.cos(radians)).toFixed(2)} ${(56 + radius * Math.sin(radians)).toFixed(2)}`;
}

function arc(from: number, to: number, radius: number, color: string, width: number): string {
	return `<path d="M${point(from, radius)} A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, radius)}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
}

function dot(angle: number, radius: number, size: number, fill: string): string {
	const [x, y] = point(angle, radius).split(" ");
	return `<circle cx="${x}" cy="${y}" r="${size}" fill="${fill}" stroke="#FFFFFF" stroke-width="4"/>`;
}

function center(hex: string, radius: number): string {
	return `<circle cx="56" cy="56" r="${radius}" fill="${hex}" stroke="#FFFFFF" stroke-width="3"/>`;
}

/**
 * Encodes a drawing. Stream Deck does not show plain SVG text, on keys or on the touch strip.
 * @param drawing SVG text.
 * @returns Data URI.
 */
export function encodeSvg(drawing: string): string {
	return `data:image/svg+xml;base64,${Buffer.from(drawing).toString("base64")}`;
}

// Hue: a color wheel with a marker. Saturation: a ring that fills with color. Brightness: a sun that lights up.
function channelIcon(channel: keyof HsvColor, { hex, hsv }: RgbSnapshot): string {
	switch (channel) {
		case "hue": {
			const wheel = Array.from({ length: 24 }, (_, index) => arc(index * 15 - 0.5, index * 15 + 15.5, 44, hsvToHex({ hue: index * 15 + 7.5, saturation: 100, value: 100 }), 14));
			return wheel.join("") + center(hex, 25) + dot(hsv.hue, 44, 9, hsvToHex({ hue: hsv.hue, saturation: 100, value: 100 }));
		}
		case "saturation": {
			const full = Math.round((hsv.saturation / 100) * 24);
			const ring = Array.from({ length: 24 }, (_, index) => arc(index * 15 - 0.5, index * 15 + 15.5, 44,
				index < full ? hsvToHex({ hue: hsv.hue, saturation: ((index + 1) / 24) * 100, value: 100 }) : "#3A3A42", 14));
			return ring.join("") + center(hex, 25);
		}
		case "value": {
			const lit = Math.round((hsv.value / 100) * 12);
			const ray = hsvToHex({ hue: hsv.hue, saturation: hsv.saturation, value: 100 });
			return Array.from({ length: 12 }, (_, index) =>
				`<path d="M${point(index * 30, 38)} L${point(index * 30, 50)}" stroke="${index < lit ? ray : "#3A3A42"}" stroke-width="8" stroke-linecap="round"/>`).join("") + center(hex, 25);
		}
	}
}

function heading(label: string, status: Status): Feedback["label"] {
	// A preview needs no text: the color on the devices stays beside it.
	return status.color === FAILED || status.text === PROBLEMS.connecting || status.text === CONFIRM ? { color: status.color, value: status.text } : { color: "#FFFFFF", value: label };
}

/**
 * Describes a color dial: what it changes, the value and the colors it goes through.
 * @param view Values to show.
 * @returns Layout values.
 */
export function renderDial(view: DialView): Feedback {
	const { channel, label, snapshot } = view;
	const { hex, hsv, pending, targetHex } = snapshot;
	// The color on the devices stays visible beside the preview.
	const applied = pending ? `<circle cx="94" cy="94" r="15" fill="${targetHex}" stroke="#FFFFFF" stroke-width="4"/>` : "";
	return {
		icon: encodeSvg(svg(112, 112, "", channelIcon(channel, snapshot) + applied)),
		indicator: { bar_bg_c: scale(channelColors(channel, hsv)), value: Math.round(channel === "hue" ? hsv.hue / 3.6 : hsv[channel]) },
		label: heading(label, describeColor(snapshot, hex)),
		value: { color: "#FFFFFF", value: channel === "hue" ? `${Math.round(hsv.hue) % 360}°` : `${Math.round(hsv[channel])}%` },
	};
}

/**
 * Describes the favorites dial: a ring with every favorite around the selected one.
 * @param view Values to show.
 * @returns Layout values.
 */
export function renderFavorites(view: FavoriteView): Feedback {
	const { hexes, index, name, status } = view;
	const selected = hexes[index]!;
	const size = 360 / hexes.length;
	const ring = hexes.length === 1 ? "" : hexes.map((hex, item) => arc(item * size, (item + 1) * size - Math.min(4, size / 4), item === index ? 45 : 43, hex, item === index ? 20 : 10)).join("");
	return {
		icon: encodeSvg(svg(112, 112, "", ring + center(selected, 25))),
		indicator: { bar_bg_c: hexes.length === 1 ? selected : scale(hexes), value: hexes.length === 1 ? 50 : Math.round((index / (hexes.length - 1)) * 100) },
		label: heading(shorten(name, 11), status),
		value: { color: "#FFFFFF", value: `${index + 1}/${hexes.length}` },
	};
}

const ICONS: Record<KeyView["icon"], (color: string) => string> = {
	check: (color) => `<path d="M50 60 L66 76 L96 42" fill="none" stroke="${color}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`,
	drop: (color) => `<path d="M72 20 C84 38 98 50 98 66 A26 26 0 0 1 46 66 C46 50 60 38 72 20 Z" fill="${color}"/>`,
	plus: (color) => `<path d="M72 34 V82 M48 58 H96" fill="none" stroke="${color}" stroke-width="11" stroke-linecap="round"/>`,
	star: (color) => `<path d="M72 28 L81 48 L103 50 L86 65 L91 87 L72 75 L53 87 L58 65 L41 50 L63 48 Z" fill="${color}"/>`,
};

/**
 * Draws a key filled with its own color.
 * @param view Values to draw.
 * @returns 144 x 144 SVG.
 */
export function renderKey(view: KeyView): string {
	const { active = false, caption, hex, icon, status } = view;
	const color = hexToRgb(hex);
	const ink = contrast(hex);
	const label = shorten(caption, 14);
	const size = [...label].length > 9 ? 17 : 22;
	return svg(144, 144, gradient("fill", [mix(color, WHITE, 0.18), hex, mix(color, BLACK, 0.25)], true),
		`<rect width="144" height="144" rx="18" fill="url(#fill)"/>`
		+ (active ? `<rect x="6" y="6" width="132" height="132" rx="14" fill="none" stroke="${ink}" stroke-width="6"/>` : "")
		// Without a caption the icon takes the middle of the key.
		+ `<g transform="translate(0 ${label || status ? 0 : 15})">${ICONS[icon](ink)}</g>`
		+ (status
			? `<rect x="0" y="102" width="144" height="42" fill="#101014"/>` + text(status.text, 72, 129, status.text.length > 13 ? 14 : 16, status.color, { anchor: "middle" })
			: label && text(label, 72, 122, size, ink, { anchor: "middle" })));
}
