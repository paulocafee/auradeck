import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AutoConnect } from "../src/controllers/auto-connect.js";
import { RgbController } from "../src/controllers/rgb-controller.js";
import { AsusRestError } from "../src/rgb/asus-rest-provider.js";

type Setup = { auto: AutoConnect; connect: ReturnType<typeof vi.fn>; reachable: ReturnType<typeof vi.fn>; rgb: RgbController; save: ReturnType<typeof vi.fn>; setColor: ReturnType<typeof vi.fn> };

function setup(): Setup {
	const connect = vi.fn(async () => "new" as const);
	const setColor = vi.fn(async () => {});
	const rgb = new RgbController({ simulated: false, connect, setCategoryColor: async (): Promise<void> => {}, setColor }, { minIntervalMs: 0 });
	const reachable = vi.fn(async () => true);
	const save = vi.fn(async () => {});
	return { auto: new AutoConnect(rgb, reachable, save), connect, reachable, rgb, save, setColor };
}

describe("automatic connection", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("never connects before the user authorizes it", async () => {
		const { auto, connect } = setup();
		for (const stored of [undefined, false, "true"]) {
			auto.restore(stored);
			await auto.tick();
		}
		expect(connect).not.toHaveBeenCalled();
	});

	it("connects at startup with a stored authorization and sends the color", async () => {
		const { auto, rgb, save, setColor } = setup();
		auto.restore(true);
		const tick = auto.tick();
		await vi.runAllTimersAsync();
		await tick;
		expect(rgb.snapshot.state).toBe("connected");
		expect(setColor).toHaveBeenCalledOnce();
		expect(save).not.toHaveBeenCalled();
	});

	it("waits for the service without attempting, then connects", async () => {
		const { auto, connect, reachable } = setup();
		auto.restore(true);
		reachable.mockResolvedValueOnce(false);
		await auto.tick();
		expect(connect).not.toHaveBeenCalled();
		const tick = auto.tick();
		await vi.runAllTimersAsync();
		await tick;
		expect(connect).toHaveBeenCalledOnce();
	});

	it("spaces out failed attempts up to five minutes", async () => {
		const { auto, connect } = setup();
		connect.mockRejectedValue(new AsusRestError("13", "recusado"));
		auto.restore(true);
		await auto.tick();
		for (const wait of [15_000, 30_000, 60_000, 120_000, 240_000, 300_000, 300_000]) {
			const calls = connect.mock.calls.length;
			vi.advanceTimersByTime(wait - 1);
			await auto.tick();
			expect(connect).toHaveBeenCalledTimes(calls);
			vi.advanceTimersByTime(1);
			await auto.tick();
			expect(connect).toHaveBeenCalledTimes(calls + 1);
		}
	});

	it("keeps spacing attempts when sessions drop right after connecting", async () => {
		const { auto, connect, setColor } = setup();
		setColor.mockRejectedValue(new AsusRestError("5", "sem sessão"));
		auto.restore(true);
		await auto.tick();
		vi.advanceTimersByTime(15_000);
		await auto.tick();
		vi.advanceTimersByTime(15_000);
		await auto.tick();
		expect(connect).toHaveBeenCalledTimes(2);
	});

	it("reconnects without delay when a stable session is lost", async () => {
		const { auto, connect, rgb, setColor } = setup();
		auto.restore(true);
		let tick = auto.tick();
		await vi.runAllTimersAsync();
		await tick;
		await auto.tick();
		vi.advanceTimersByTime(60_000);
		await auto.tick();
		setColor.mockRejectedValueOnce(new AsusRestError("5", "sem sessão"));
		const failed = rgb.apply();
		await vi.runAllTimersAsync();
		expect(await failed).toBe(false);
		tick = auto.tick();
		await vi.runAllTimersAsync();
		await tick;
		expect(connect).toHaveBeenCalledTimes(2);
		expect(rgb.snapshot.state).toBe("connected");
	});

	it("saves the decision once and stops when turned off", async () => {
		const { auto, connect, save } = setup();
		await auto.setEnabled(true);
		await auto.setEnabled(true);
		await auto.setEnabled(false);
		expect(save.mock.calls).toEqual([[true], [false]]);
		await auto.tick();
		expect(connect).not.toHaveBeenCalled();
	});
});
