import { describe, expect, it, vi } from "vitest";

vi.mock("@elgato/streamdeck", () => ({
	default: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
	action: () => (target: unknown): unknown => target,
	SingletonAction: class { public readonly actions: unknown[] = []; },
}));

import { BrightnessDialAction, FavoriteDialAction, HueDialAction, SaturationDialAction } from "../src/actions/color-dial-actions.js";
import { ApplyColorKeyAction, ApplyFavoriteKeyAction, SaveFavoriteKeyAction } from "../src/actions/color-key-actions.js";
import { RgbController } from "../src/controllers/rgb-controller.js";
import { FavoriteStore } from "../src/favorites/favorite-store.js";
import { SimulatedRgbProvider } from "../src/rgb/simulated-rgb-provider.js";
import type { RealRgbProvider } from "../src/rgb/rgb-provider.js";

function dial(): { isDial: () => boolean; setFeedback: ReturnType<typeof vi.fn>; showAlert: ReturnType<typeof vi.fn> } {
	return { isDial: (): boolean => true, setFeedback: vi.fn(async () => {}), showAlert: vi.fn(async () => {}) };
}
function key(): { isKey: () => boolean; setTitle: ReturnType<typeof vi.fn>; setImage: ReturnType<typeof vi.fn>; showOk: ReturnType<typeof vi.fn>; showAlert: ReturnType<typeof vi.fn> } {
	return { isKey: (): boolean => true, setTitle: vi.fn(async () => {}), setImage: vi.fn(async () => {}), showOk: vi.fn(async () => {}), showAlert: vi.fn(async () => {}) };
}

describe("visible color actions", () => {
	it("updates every dial from shared HSV, and pressing hue reapplies", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		const favorites = new FavoriteStore();
		const actions = [new HueDialAction(rgb), new SaturationDialAction(rgb), new BrightnessDialAction(rgb), new FavoriteDialAction(rgb, favorites)];
		const dials = actions.map(() => dial());
		actions.forEach((action, index) => {
			(action.actions as unknown[]).push(dials[index]);
		});
		await Promise.all(actions.map((action, index) => action.onWillAppear({ action: dials[index] } as never)));
		for (let i = 0; i < 3; i++) await actions[i]!.onDialRotate({ action: dials[i], payload: { ticks: 1 } } as never);
		expect(rgb.snapshot.hsv).toMatchObject({ hue: expect.any(Number), saturation: expect.any(Number), value: expect.any(Number) });
		for (const item of dials) expect(item.setFeedback.mock.calls.length).toBeGreaterThan(1);
		const apply = vi.spyOn(rgb, "apply");
		await actions[0]!.onDialDown({ action: dials[0] } as never);
		expect(apply).toHaveBeenCalledOnce();
		await actions[3]!.onDialRotate({ action: dials[3], payload: { ticks: -1 } } as never);
		expect(favorites.current.name).toBe("Rose");
		await actions[3]!.onDialDown({ action: dials[3] } as never);
		expect(rgb.snapshot.hex).toBe("#FB7185");
	});

	it("reports dial failures without mutating unrelated favorites", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		const favorites = new FavoriteStore();
		const actions = [new HueDialAction(rgb), new SaturationDialAction(rgb), new BrightnessDialAction(rgb)];
		vi.spyOn(rgb, "adjust").mockRejectedValue(new Error("falha"));
		for (const action of actions) {
			const control = dial();
			await action.onDialRotate({ action: control, payload: { ticks: 1 } } as never);
			expect(control.showAlert).toHaveBeenCalledOnce();
		}
		const favorite = new FavoriteDialAction(rgb, favorites);
		const control = dial();
		vi.spyOn(rgb, "applyRgb").mockRejectedValueOnce(new Error("falha"));
		await favorite.onDialDown({ action: control } as never);
		expect(control.showAlert).toHaveBeenCalledOnce();
		expect(favorites.index).toBe(0);
	});

	it("shows the current color and applies it, reporting failures", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		const action = new ApplyColorKeyAction(rgb);
		const button = key();
		(action.actions as unknown[]).push(button);
		await action.onWillAppear({ action: button } as never);
		await rgb.applyRgb({ red: 255, green: 0, blue: 0 });
		await vi.waitFor(() => expect(button.setImage.mock.calls.some(([image]) => String(image).includes("#FF0000"))).toBe(true));
		await action.onKeyDown({ action: button } as never);
		expect(button.showOk).not.toHaveBeenCalled();
		vi.spyOn(rgb, "apply").mockRejectedValueOnce(new Error("falha"));
		await action.onKeyDown({ action: button } as never);
		expect(button.showAlert).toHaveBeenCalledOnce();
	});

	it("confirms real apply actions only after the provider accepts the command", async () => {
		const setColor = vi.fn(async (color) => color);
		const real: RealRgbProvider = {
			simulated: false, connect: async () => {}, setColor,
			getColor: async () => ({ red: 0, green: 0, blue: 0 }), setCategoryColor: async () => {},
		};
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.connect();
		const colorButton = key();
		await new ApplyColorKeyAction(rgb).onKeyDown({ action: colorButton } as never);
		expect(colorButton.showOk).toHaveBeenCalledOnce();
		const favorites = new FavoriteStore();
		favorites.move(1);
		const favoriteButton = key();
		await new ApplyFavoriteKeyAction(rgb, favorites).onKeyDown({ action: favoriteButton } as never);
		expect(favoriteButton.showOk).toHaveBeenCalledOnce();
		expect(rgb.snapshot.hex).toBe("#22D3EE");
		expect(setColor).toHaveBeenCalledTimes(3);
	});

	it("applies the selected favorite without advancing and signals offline", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		const favorites = new FavoriteStore();
		favorites.move(2);
		const action = new ApplyFavoriteKeyAction(rgb, favorites);
		const button = key();
		await action.onWillAppear({ action: button } as never);
		await action.onKeyDown({ action: button } as never);
		expect(favorites.index).toBe(2);
		expect(rgb.snapshot.hex).toBe("#F97316");
		expect(button.setTitle).toHaveBeenCalledWith("Selecionado\nSEM ENVIO");
		vi.spyOn(rgb, "applyRgb").mockRejectedValueOnce(new Error("falha"));
		await action.onKeyDown({ action: button } as never);
		expect(button.showAlert).toHaveBeenCalledOnce();
	});

	it("saves the configured name with feedback and reports persistence errors", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		await rgb.applyRgb({ red: 1, green: 2, blue: 3 });
		const persist = vi.fn(async () => {});
		const favorites = new FavoriteStore(persist);
		const action = new SaveFavoriteKeyAction(rgb, favorites);
		const button = key();
		await action.onWillAppear({ action: button } as never);
		await action.onKeyDown({ action: button, payload: { settings: { name: "Minha cor" } } } as never);
		expect(favorites.current.name).toBe("Minha cor");
		expect(button.setTitle).toHaveBeenCalledWith("Favorito\nSALVO");
		await action.onKeyDown({ action: button, payload: { settings: {} } } as never);
		expect(button.setTitle).toHaveBeenCalledWith("Já salvo");
		await rgb.applyRgb({ red: 4, green: 5, blue: 6 });
		persist.mockRejectedValueOnce(new Error("falha"));
		await action.onKeyDown({ action: button, payload: { settings: {} } } as never);
		expect(button.showAlert).toHaveBeenCalledOnce();
	});
});
