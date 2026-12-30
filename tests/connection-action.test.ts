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
import { SimulatedRgbProvider } from "../src/rgb/simulated-rgb-provider.js";
import type { RealRgbProvider } from "../src/rgb/rgb-provider.js";
import type { AsusRestProvider } from "../src/rgb/asus-rest-provider.js";

describe("connection key", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("requires two touches and sends the current color only after acquisition", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
		let resolveConnect!: () => void;
		const connect = vi.fn(() => new Promise<void>((resolve) => { resolveConnect = resolve; }));
		const setColor = vi.fn(async (color) => color);
		const real: RealRgbProvider = {
			simulated: false, connect, setColor,
			getColor: async () => ({ red: 0, green: 0, blue: 0 }),
			setCategoryColor: async () => {},
		};
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.applyRgb({ red: 255, green: 100, blue: 0 });
		const action = new ConnectionAction(rgb, {} as AsusRestProvider);
		const key = { setTitle: vi.fn(async () => {}), showOk: vi.fn(async () => {}), showAlert: vi.fn(async () => {}) };
		const event = { action: key } as Parameters<ConnectionAction["onKeyDown"]>[0];

		await action.onKeyDown(event);
		expect(connect).not.toHaveBeenCalled();
		const second = action.onKeyDown(event);
		expect(connect).toHaveBeenCalledTimes(1);
		expect(rgb.snapshot.state).toBe("connecting");
		expect(setColor).not.toHaveBeenCalled();
		await action.onKeyDown(event);
		expect(connect).toHaveBeenCalledTimes(1);
		resolveConnect();
		await vi.runAllTimersAsync();
		await second;
		expect(setColor).toHaveBeenCalledWith({ red: 255, green: 100, blue: 0 });
		expect(rgb.snapshot).toMatchObject({ state: "real", simulated: false, accepted: true });
		expect(key.showOk).toHaveBeenCalledOnce();
	});

	it("does not acquire when the second touch is outside the confirmation window", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
		const rgb = new RgbController(new SimulatedRgbProvider());
		const connect = vi.spyOn(rgb, "connect");
		const action = new ConnectionAction(rgb, {} as AsusRestProvider);
		const key = { setTitle: vi.fn(async () => {}), showOk: vi.fn(async () => {}), showAlert: vi.fn(async () => {}) };
		const event = { action: key } as Parameters<ConnectionAction["onKeyDown"]>[0];
		await action.onKeyDown(event);
		await vi.advanceTimersByTimeAsync(5001);
		await action.onKeyDown(event);
		expect(connect).not.toHaveBeenCalled();
	});
});
