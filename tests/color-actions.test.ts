import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("@elgato/streamdeck", () => ({
	default: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
	action: () => (target: unknown): unknown => target,
	SingletonAction: class { public readonly actions: unknown[] = []; },
}));

import { BrightnessDialAction, FavoriteDialAction, HueDialAction, readStep, SaturationDialAction } from "../src/actions/color-dial-actions.js";
import { ApplyFavoriteKeyAction, FixedColorKeyAction, SaveFavoriteKeyAction } from "../src/actions/color-key-actions.js";
import { RgbController } from "../src/controllers/rgb-controller.js";
import { FavoriteStore } from "../src/favorites/favorite-store.js";
import type { Feedback } from "../src/ui/render.js";

type Mock = ReturnType<typeof vi.fn>;
type Control = Record<"isDial" | "isKey" | "setFeedback" | "setImage" | "showAlert", Mock> & { id: string };
type Appearing = { readonly actions: unknown; onWillAppear: (ev: never) => unknown };

let count = 0;

// Puts an action on a fake deck.
async function place(action: Appearing, kind: "dial" | "key", settings = {}): Promise<Control> {
	const control: Control = {
		id: `control-${count++}`, isDial: vi.fn(() => kind === "dial"), isKey: vi.fn(() => kind === "key"),
		setFeedback: vi.fn(async () => {}), setImage: vi.fn(async () => {}), showAlert: vi.fn(async () => {}),
	};
	(action.actions as unknown[]).push(control);
	await action.onWillAppear({ action: control, payload: { settings } } as never);
	return control;
}

// Text of a key drawing, or every value of a dial with its icon decoded.
const drawing = (control: Control): string => {
	const { icon, ...rest } = control.isKey() ? { icon: String(control.setImage.mock.lastCall![0]) } : (control.setFeedback.mock.lastCall![0] as Feedback);
	// Stream Deck does not show plain SVG text.
	expect(icon).toMatch(/^data:image\/svg\+xml;base64,/);
	return JSON.stringify(rest) + Buffer.from(icon.split(",")[1]!, "base64").toString();
};
const event = (control: Control, payload = {}): never => ({ action: control, payload: { settings: {}, ...payload } }) as never;

function setup(): { connect: Mock; rgb: RgbController; setColor: Mock } {
	const connect = vi.fn(async () => "new" as const);
	const setColor = vi.fn(async () => {});
	return { connect, rgb: new RgbController({ simulated: false, connect, setColor }, { minIntervalMs: 0 }), setColor };
}

describe("dials", () => {
	it("applies the preview when the touch strip is tapped", async () => {
		const { connect, rgb, setColor } = setup();
		const action = new HueDialAction(rgb);
		const control = await place(action, "dial");
		action.onDialRotate(event(control, { ticks: 24 }));
		await action.onTouchTap(event(control));
		expect(setColor.mock.calls).toEqual([[{ red: 0, green: 255, blue: 0 }]]);
		connect.mockRejectedValue(new Error("failed"));
		await new FavoriteDialAction(new RgbController({ simulated: false, connect, setColor }), new FavoriteStore()).onTouchTap(event(control));
		expect(control.showAlert).toHaveBeenCalledOnce();
	});

	it("fills every layout item, none of them controlled by Stream Deck", async () => {
		const control = await place(new HueDialAction(setup().rgb), "dial");
		const { items } = JSON.parse(readFileSync("com.paulocafee.auradeck.sdPlugin/layouts/dial.json", "utf8")) as { items: { key: string }[] };
		const keys = items.map(({ key }) => key).sort();
		await vi.waitFor(() => expect(Object.keys(control.setFeedback.mock.lastCall![0] as Feedback).sort()).toEqual(keys));
		expect(keys).not.toContain("title");
	});

	it("previews while turning and applies, connecting by itself, on press", async () => {
		const { connect, rgb, setColor } = setup();
		const action = new HueDialAction(rgb);
		const control = await place(action, "dial");
		action.onDialRotate(event(control, { ticks: 24 }));
		expect(rgb.snapshot).toMatchObject({ hex: "#00FF00", pending: true, targetHex: "#FF0000" });
		await vi.waitFor(() => expect(drawing(control)).toContain("120°"));
		expect(drawing(control)).toContain('"value":"Hue"');
		// The color still on the devices stays beside the preview.
		expect(drawing(control)).toMatch(/cx="94"[^>]*fill="#FF0000"/);
		expect(connect).not.toHaveBeenCalled();

		await action.onDialDown(event(control));
		expect(connect).toHaveBeenCalledOnce();
		expect(setColor.mock.calls).toEqual([[{ red: 0, green: 255, blue: 0 }]]);
		await vi.waitFor(() => expect(drawing(control)).toContain('"value":"Hue"'));
		expect(control.showAlert).not.toHaveBeenCalled();
	});

	it("applies while turning only when live is on", async () => {
		const { connect, rgb, setColor } = setup();
		await rgb.connect();
		setColor.mockClear();
		rgb.live = true;
		const action = new HueDialAction(rgb);
		const control = await place(action, "dial");
		action.onDialRotate(event(control, { ticks: 24 }));
		await vi.waitFor(() => expect(setColor).toHaveBeenCalledWith({ red: 0, green: 255, blue: 0 }));
		const favorites = new FavoriteStore();
		const favorite = new FavoriteDialAction(rgb, favorites);
		favorite.onDialRotate(event(await place(favorite, "dial"), { ticks: 2 }));
		await vi.waitFor(() => expect(setColor).toHaveBeenLastCalledWith({ red: 0, green: 0, blue: 255 }));
		expect(connect).toHaveBeenCalledOnce();
	});

	it("uses the step of each dial", async () => {
		const { rgb } = setup();
		const hue = new HueDialAction(rgb);
		hue.onDialRotate(event(await place(hue, "dial"), { ticks: 1, settings: { step: 50 } }));
		const saturation = new SaturationDialAction(rgb);
		saturation.onDialRotate(event(await place(saturation, "dial"), { ticks: -3, settings: { step: 1 } }));
		const brightness = new BrightnessDialAction(rgb);
		const control = await place(brightness, "dial", { step: 10 });
		brightness.onDialRotate(event(control, { ticks: -1, settings: { step: 10 } }));
		expect(rgb.snapshot.hsv).toEqual({ hue: 50, saturation: 97, value: 90 });
		await vi.waitFor(() => expect(drawing(control)).toContain("90%"));
		expect([readStep({}, 100), readStep({ step: 0 }, 100), readStep({ step: 500 }, 180), readStep({ step: "x" as never }, 100)]).toEqual([5, 1, 180, 5]);
	});

	it("browses favorites without applying and applies on press", async () => {
		const { rgb, setColor } = setup();
		const action = new FavoriteDialAction(rgb, new FavoriteStore());
		const control = await place(action, "dial");
		action.onDialRotate(event(control, { ticks: -1 }));
		await vi.waitFor(() => expect(drawing(control)).toContain("Pink"));
		expect(setColor).not.toHaveBeenCalled();
		await action.onDialDown(event(control));
		expect(rgb.snapshot).toMatchObject({ hex: "#FF0080", accepted: true });
	});

	it("shows a failed connection and alerts once per press", async () => {
		const { connect, rgb } = setup();
		connect.mockRejectedValue(new Error("falha"));
		const action = new HueDialAction(rgb);
		const control = await place(action, "dial");
		await action.onDialDown(event(control));
		expect(control.showAlert).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(drawing(control)).toContain("CONNECTION ERROR"));
	});
});

describe("keys", () => {
	it("applies the color chosen for each key, connecting by itself", async () => {
		const { connect, rgb } = setup();
		const action = new FixedColorKeyAction(rgb);
		const settings = { color: "#00ffff", name: "Mar <1>" };
		const control = await place(action, "key", settings);
		expect(drawing(control)).toContain("Mar &#60;1&#62;");
		await action.onKeyDown(event(control, { settings }));
		expect(connect).toHaveBeenCalledOnce();
		expect(rgb.snapshot).toMatchObject({ hex: "#00FFFF", accepted: true });
		await vi.waitFor(() => expect(drawing(control)).toContain("stroke-width=\"6\""));
	});

	it("fills the key with the chosen color as soon as the panel changes it", async () => {
		const { rgb } = setup();
		const action = new FixedColorKeyAction(rgb);
		const control = await place(action, "key");
		expect(drawing(control)).toContain('stop-color="#FF0000"');
		action.onDidReceiveSettings(event(control, { settings: { color: "#8000FF" } }));
		await vi.waitFor(() => expect(drawing(control)).toContain('stop-color="#8000FF"'));
		expect(drawing(control)).not.toContain("</text>");
		const favorite = new ApplyFavoriteKeyAction(rgb, new FavoriteStore());
		const other = await place(favorite, "key");
		favorite.onDidReceiveSettings(event(other, { settings: { favorite: "#00FFFF" } }));
		await vi.waitFor(() => expect(drawing(other)).toContain('stop-color="#00FFFF"'));
	});

	it("applies a fixed favorite, even a deleted one, or the one on the dial", async () => {
		const { rgb } = setup();
		const favorites = new FavoriteStore();
		const action = new ApplyFavoriteKeyAction(rgb, favorites);
		const fixed = await place(action, "key", { favorite: "#0000FF" });
		expect(drawing(fixed)).toContain("Blue");
		await favorites.remove("#0000FF");
		await action.onKeyDown(event(fixed, { settings: { favorite: "#0000FF" } }));
		expect(rgb.snapshot.hex).toBe("#0000FF");
		favorites.move(1);
		await action.onKeyDown(event(await place(action, "key")));
		expect(rgb.snapshot.hex).toBe("#00FF00");
	});

	it("saves the shown color and reports persistence errors", async () => {
		const { rgb } = setup();
		const persist = vi.fn(async () => {});
		const favorites = new FavoriteStore(persist);
		const action = new SaveFavoriteKeyAction(rgb, favorites);
		const control = await place(action, "key");
		void rgb.adjust("hue", 30);
		await action.onKeyDown(event(control, { settings: { name: "Laranja" } }));
		expect(favorites.current).toMatchObject({ name: "Laranja", color: { red: 255, green: 128, blue: 0 } });
		await vi.waitFor(() => expect(drawing(control)).toContain(">SAVED<"));
		persist.mockRejectedValueOnce(new Error("falha"));
		await action.onKeyDown(event(control, { settings: { name: "Outro" } }));
		expect(control.showAlert).toHaveBeenCalledOnce();
	});

	it("collapses fast changes and does not redraw an unchanged key", async () => {
		const { rgb } = setup();
		const control = await place(new SaveFavoriteKeyAction(rgb, new FavoriteStore()), "key");
		for (let turn = 0; turn < 100; turn++) void rgb.adjust("hue", 1);
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(control.setImage).toHaveBeenCalledTimes(2);
		expect(drawing(control)).toContain(rgb.snapshot.hex);
	});
});
