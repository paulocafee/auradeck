import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@elgato/streamdeck", () => ({
	default: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, ui: {} },
	action: () => (target: unknown): unknown => target,
	SingletonAction: class {
		public readonly actions: unknown[] = [];
	},
}));

import { ConnectionAction } from "../src/actions/connection-action.js";
import { RgbController } from "../src/controllers/rgb-controller.js";
import { AsusRequestError, type AsusRestProvider } from "../src/rgb/asus-rest-provider.js";
import type { RgbProvider } from "../src/rgb/rgb-provider.js";

type Auto = { enabled: boolean; setEnabled: ReturnType<typeof vi.fn> };
type Key = Record<"isKey" | "setTitle" | "showAlert" | "showOk", ReturnType<typeof vi.fn>>;

function setup(connect: RgbProvider["connect"], enabled = false): { auto: Auto; key: Key; press: () => Promise<void>; rgb: RgbController; setColor: ReturnType<typeof vi.fn> } {
	const setColor = vi.fn(async () => {});
	const rgb = new RgbController({ simulated: false, connect, setCategoryColor: async (): Promise<void> => {}, setColor }, { minIntervalMs: 0 });
	const auto = { enabled, setEnabled: vi.fn(async () => {}) };
	const action = new ConnectionAction(rgb, {} as AsusRestProvider, { status: vi.fn() }, auto);
	const key = { isKey: vi.fn(() => true), setTitle: vi.fn(async () => {}), showAlert: vi.fn(async () => {}), showOk: vi.fn(async () => {}) };
	(action.actions as unknown[]).push(key);
	return { auto, key, press: (): Promise<void> => action.onKeyDown({ action: key } as never), rgb, setColor };
}

describe("connection key", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("requires two touches and sends the current color only after acquisition", async () => {
		let acquired!: () => void;
		const connect = vi.fn(() => new Promise<"new">((resolve) => { acquired = (): void => resolve("new"); }));
		const { auto, key, press, rgb, setColor } = setup(connect);
		await rgb.applyRgb({ red: 255, green: 100, blue: 0 });

		await press();
		expect(connect).not.toHaveBeenCalled();
		const second = press();
		await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(1));
		expect(rgb.snapshot.state).toBe("connecting");
		expect(setColor).not.toHaveBeenCalled();
		await press();
		acquired();
		await second;
		expect(connect).toHaveBeenCalledTimes(1);
		expect(setColor).toHaveBeenCalledWith({ red: 255, green: 100, blue: 0 });
		expect(key.showOk).toHaveBeenCalledOnce();
		expect(auto.setEnabled).toHaveBeenCalledWith(true);
		expect(key.setTitle).toHaveBeenLastCalledWith("ASUS\nACEITO");
	});

	it("does not acquire when the second touch is outside the confirmation window", async () => {
		vi.useFakeTimers();
		const connect = vi.fn(async () => "new" as const);
		const { press } = setup(connect);
		await press();
		await vi.advanceTimersByTimeAsync(5001);
		await press();
		expect(connect).not.toHaveBeenCalled();
	});

	it("connects with one touch once authorized", async () => {
		const connect = vi.fn(async () => "new" as const);
		const { press } = setup(connect, true);
		await press();
		expect(connect).toHaveBeenCalledOnce();
	});

	it("does not remember a failed authorization and keeps repeated automatic failures quiet", async () => {
		const connect = vi.fn(async () => { throw new AsusRequestError("refused", "parado"); });
		const { auto, key, press, rgb } = setup(connect);
		await press();
		await press();
		await vi.waitFor(() => expect(key.showAlert).toHaveBeenCalledOnce());
		expect(auto.setEnabled).not.toHaveBeenCalled();
		await rgb.connect();
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(key.showAlert).toHaveBeenCalledOnce();
	});

	it("alerts once per failure and accepts a new attempt", async () => {
		const connect = vi.fn(async () => "new" as const).mockRejectedValueOnce(new AsusRequestError("refused", "parado"));
		const { key, press, rgb } = setup(connect);
		await press();
		await press();
		await vi.waitFor(() => expect(key.setTitle).toHaveBeenLastCalledWith("ASUS\nSERV. OFF"));
		expect(key.showAlert).toHaveBeenCalledOnce();
		await press();
		await press();
		expect(rgb.snapshot.state).toBe("connected");
	});
});
