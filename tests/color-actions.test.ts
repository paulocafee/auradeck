import { describe, expect, it, vi } from "vitest";

vi.mock("@elgato/streamdeck", () => ({
	default: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, ui: { sendToPropertyInspector: vi.fn(async () => {}) } },
	action: () => (target: unknown): unknown => target,
	SingletonAction: class { public readonly actions: unknown[] = []; },
}));

import streamDeck from "@elgato/streamdeck";

import { BrightnessDialAction, FavoriteDialAction, HueDialAction, SaturationDialAction } from "../src/actions/color-dial-actions.js";
import { ApplyColorKeyAction, ApplyFavoriteKeyAction, SaveFavoriteKeyAction } from "../src/actions/color-key-actions.js";
import { RgbController } from "../src/controllers/rgb-controller.js";
import { FavoriteStore } from "../src/favorites/favorite-store.js";
import type { RgbProvider } from "../src/rgb/rgb-provider.js";
import { SimulatedRgbProvider } from "../src/rgb/simulated-rgb-provider.js";

type Mock = ReturnType<typeof vi.fn>;
const dial = (): Record<"isDial" | "setFeedback" | "showAlert", Mock> =>
	({ isDial: vi.fn(() => true), setFeedback: vi.fn(async () => {}), showAlert: vi.fn(async () => {}) });
const key = (): Record<"isKey" | "setImage" | "setTitle" | "showAlert" | "showOk", Mock> =>
	({ isKey: vi.fn(() => true), setImage: vi.fn(async () => {}), setTitle: vi.fn(async () => {}), showAlert: vi.fn(async () => {}), showOk: vi.fn(async () => {}) });

async function connected(setColor: RgbProvider["setColor"] = async (): Promise<void> => {}): Promise<RgbController> {
	const rgb = new RgbController({ simulated: false, connect: async (): Promise<"new"> => "new", setCategoryColor: async (): Promise<void> => {}, setColor }, { minIntervalMs: 0 });
	await rgb.connect();
	return rgb;
}

describe("visible color actions", () => {
	it("updates every dial from the shared HSV and applies on press", async () => {
		const rgb = await connected();
		const favorites = new FavoriteStore();
		const actions = [new HueDialAction(rgb), new SaturationDialAction(rgb), new BrightnessDialAction(rgb), new FavoriteDialAction(rgb, favorites)];
		const dials = actions.map(() => dial());
		actions.forEach((action, index) => (action.actions as unknown[]).push(dials[index]));
		await rgb.applyRgb({ red: 100, green: 50, blue: 50 });
		const before = rgb.snapshot.hsv;
		for (let i = 0; i < 3; i++) await actions[i]!.onDialRotate({ action: dials[i], payload: { ticks: 1 } } as never);
		expect(rgb.snapshot.hsv.hue).toBeCloseTo(before.hue + 5);
		expect(rgb.snapshot.hsv.saturation).toBeCloseTo(before.saturation + 2);
		expect(rgb.snapshot.hsv.value).toBeCloseTo(before.value + 2);
		for (const item of dials.slice(0, 3)) expect(item.setFeedback).toHaveBeenCalled();
		await actions[3]!.onDialRotate({ action: dials[3], payload: { ticks: -1 } } as never);
		expect(favorites.current.name).toBe("Rose");
		await actions[3]!.onDialDown({ action: dials[3] } as never);
		expect(rgb.snapshot).toMatchObject({ hex: "#FB7185", accepted: true });
		expect(dials[3]!.showAlert).not.toHaveBeenCalled();
	});

	it("does not alert per tick when a command fails, and shows the real state", async () => {
		const setColor = vi.fn(async () => {});
		const rgb = await connected(setColor);
		setColor.mockRejectedValue(new Error("falha"));
		const action = new HueDialAction(rgb);
		const control = dial();
		(action.actions as unknown[]).push(control);
		await Promise.all(Array.from({ length: 20 }, () => action.onDialRotate({ action: control, payload: { ticks: 1 } } as never)));
		await vi.waitFor(() => expect(rgb.snapshot.state).toBe("communicationError"));
		expect(control.showAlert).not.toHaveBeenCalled();
		expect(control.setFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Matiz · ERRO COM." }));
		await action.onDialDown({ action: control } as never);
		expect(control.showAlert).toHaveBeenCalledOnce();
	});

	it("labels a simulation as such even when connected", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider(), { minIntervalMs: 0 });
		await rgb.connect();
		const button = key();
		await new ApplyColorKeyAction(rgb).onWillAppear({ action: button } as never);
		expect(button.setTitle).toHaveBeenCalledWith(expect.stringContaining("SIMULAÇÃO"));
	});

	it("confirms apply actions only after the provider accepts the command", async () => {
		const setColor = vi.fn(async () => {});
		const rgb = await connected(setColor);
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

	it("signals that nothing was sent while disconnected", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		const favorites = new FavoriteStore();
		favorites.move(2);
		const favoriteButton = key();
		await new ApplyFavoriteKeyAction(rgb, favorites).onKeyDown({ action: favoriteButton } as never);
		expect(favorites.index).toBe(2);
		expect(rgb.snapshot).toMatchObject({ hex: "#F97316", accepted: false });
		expect(favoriteButton.setTitle).toHaveBeenCalledWith("Selecionado\nSEM ENVIO");
		const colorButton = key();
		await new ApplyColorKeyAction(rgb).onKeyDown({ action: colorButton } as never);
		expect(colorButton.showAlert).toHaveBeenCalledOnce();
	});

	it("saves, renames and removes favorites, reporting persistence errors", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		await rgb.applyRgb({ red: 1, green: 2, blue: 3 });
		const persist = vi.fn(async () => {});
		const favorites = new FavoriteStore(persist);
		const action = new SaveFavoriteKeyAction(rgb, favorites);
		const button = key();
		const press = (name?: string): Promise<void> => action.onKeyDown({ action: button, payload: { settings: name ? { name } : {} } } as never);
		await press("Minha cor");
		expect(button.setTitle).toHaveBeenLastCalledWith("Favorito\nSALVO");
		await press();
		expect(button.setTitle).toHaveBeenLastCalledWith("Já salvo");
		await press("Outro nome");
		expect(favorites.current.name).toBe("Outro nome");

		await action.onSendToPlugin({ payload: { command: "removeFavorite", hex: "#010203" } } as never);
		expect(favorites.all).toHaveLength(4);
		expect(streamDeck.ui.sendToPropertyInspector).toHaveBeenLastCalledWith(expect.objectContaining({ message: "Favorito excluído." }));

		persist.mockRejectedValueOnce(new Error("falha"));
		await press();
		expect(button.showAlert).toHaveBeenCalledOnce();
	});
});
