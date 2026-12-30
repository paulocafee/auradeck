import type { ConnectionState, RgbSnapshot } from "../controllers/rgb-controller.js";
import { hexToRgb, type HsvColor, hsvToHex, type RgbColor, rgbToHex } from "../utils/color.js";

const FONT = 'font-family="Segoe UI, Arial, sans-serif"';
const BLACK: RgbColor = { red: 14, green: 14, blue: 18 };
const WHITE: RgbColor = { red: 255, green: 255, blue: 255 };
const PENDING = "#FFC933";
const FAILED = "#FF6B6B";
const APPLIED = "#5CF29A";
const NEUTRAL = "#D5D5DE";

const PROBLEMS: Partial<Record<ConnectionState, string>> = {
	acquisitionError: "ERRO ASUS",
	communicationError: "ERRO DE CONEXÃO",
	connecting: "CONECTANDO…",
	serviceUnavailable: "SERVIÇO PARADO",
	unknown: "SEM RESPOSTA",
};

export type Status = { readonly color: string; readonly text: string };

export type DialView = {
	readonly channel: keyof HsvColor;
	readonly label: string;
	readonly snapshot: RgbSnapshot;
	readonly step: number;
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
	readonly icon?: "check" | "plus" | "star";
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
	const { simulated, state } = snapshot;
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
	if (hex !== snapshot.targetHex) return { color: PENDING, text: "CLIQUE P/ APLICAR" };
	if (snapshot.simulated) return { color: NEUTRAL, text: "SIMULAÇÃO" };
	if (snapshot.sending) return { color: NEUTRAL, text: "ENVIANDO…" };
	return isOnDevices(snapshot, hex) ? { color: APPLIED, text: "APLICADO" } : { color: NEUTRAL, text: "CLIQUE P/ APLICAR" };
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

/**
 * Draws a color dial: the shown color, the channel scale and what is on the devices.
 * @param view Values to draw.
 * @returns 200 x 100 SVG.
 */
export function renderDial(view: DialView): string {
	const { channel, label, snapshot, step } = view;
	const { hex, hsv, pending, targetHex } = snapshot;
	const unit = channel === "hue" ? "°" : "%";
	const position = 14 + (hsv[channel] / (channel === "hue" ? 360 : 100)) * 172;
	const marker = channel === "hue" ? hsvToHex({ hue: hsv.hue, saturation: 100, value: 100 }) : hex;
	const status = describeColor(snapshot, hex);
	const color = hexToRgb(hex);
	const number = channel === "hue" ? Math.round(hsv.hue) % 360 : Math.round(hsv[channel]);

	return svg(200, 100, gradient("back", [mix(BLACK, color, 0.45), mix(BLACK, color, 0.12)]) + gradient("scale", channelColors(channel, hsv)),
		`<rect width="200" height="100" fill="url(#back)"/>`
		+ text(label, 12, 18, 12, NEUTRAL)
		+ text(`${number}${unit}`, 12, 49, 30, "#FFFFFF")
		+ text(`±${step}`, 188, 18, 12, NEUTRAL, { anchor: "end" })
		// The color on the devices stays visible beside the preview.
		+ `<rect x="100" y="25" width="88" height="28" rx="8" fill="${hex}" stroke="#FFFFFF" stroke-width="2"/>`
		+ (pending ? `<circle cx="116" cy="39" r="8" fill="${targetHex}" stroke="#FFFFFF" stroke-width="2"/>` : "")
		+ `<rect x="12" y="62" width="176" height="12" rx="6" fill="url(#scale)"/>`
		+ `<circle cx="${position.toFixed(1)}" cy="68" r="8" fill="${marker}" stroke="#FFFFFF" stroke-width="3"/>`
		+ text(status.text, 12, 94, 12, status.color)
		+ text(hex, 188, 94, 12, "#FFFFFF", { anchor: "end" }));
}

/**
 * Draws the favorites dial: the selected color between its neighbors.
 * @param view Values to draw.
 * @returns 200 x 100 SVG.
 */
export function renderFavorites(view: FavoriteView): string {
	const { hexes, index, name, status } = view;
	const selected = hexes[index]!;
	const color = hexToRgb(selected);
	const reach = Math.min(2, Math.floor((hexes.length - 1) / 2));
	let swatches = "";
	for (let offset = -reach; offset <= reach; offset++) {
		if (offset === 0) continue;
		const hex = hexes[(index + offset + hexes.length) % hexes.length]!;
		swatches += `<circle cx="${100 + offset * 38}" cy="39" r="${Math.abs(offset) === 1 ? 13 : 9}" fill="${hex}" stroke="#FFFFFF" stroke-width="1"/>`;
	}
	return svg(200, 100, gradient("back", [mix(BLACK, color, 0.45), mix(BLACK, color, 0.12)]),
		`<rect width="200" height="100" fill="url(#back)"/>`
		+ text("FAVORITOS", 12, 14, 11, NEUTRAL)
		+ text(`${index + 1}/${hexes.length}`, 188, 14, 11, NEUTRAL, { anchor: "end" })
		+ swatches
		+ `<circle cx="100" cy="39" r="19" fill="${selected}" stroke="#FFFFFF" stroke-width="3"/>`
		+ text(shorten(name, 18), 100, 76, 16, "#FFFFFF", { anchor: "middle" })
		+ text(status.text, 100, 94, 11, status.color, { anchor: "middle" }));
}

const ICONS: Record<NonNullable<KeyView["icon"]>, (color: string) => string> = {
	check: (color) => `<path d="M50 60 L66 76 L96 42" fill="none" stroke="${color}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`,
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
		+ (icon ? ICONS[icon](ink) : "")
		+ (status
			? `<rect x="0" y="102" width="144" height="42" fill="#101014"/>` + text(status.text, 72, 129, status.text.length > 13 ? 14 : 16, status.color, { anchor: "middle" })
			: text(label, 72, icon ? 122 : 82, size, ink, { anchor: "middle" })));
}
