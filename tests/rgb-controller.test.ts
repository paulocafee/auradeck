import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ServiceStatus } from "../src/controllers/asus-bridge-client.js";
import { RgbController, type RgbControllerOptions } from "../src/controllers/rgb-controller.js";
import { AsusRestProvider } from "../src/rgb/asus-rest-provider.js";

type Reply = (method: string, response: ServerResponse) => string | undefined;
const RED = { red: 255, green: 0, blue: 0 };

// Every request goes to a local fake: tests must never reach the ASUS service.
describe("ASUS session", () => {
	let server: Server | undefined;
	const calls: { body: string; method: string; path: string }[] = [];
	const logs: string[] = [];

	afterEach(async () => {
		calls.length = 0;
		logs.length = 0;
		server?.closeAllConnections();
		await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
		server = undefined;
	});

	async function setup(reply: Reply = () => "0", options: RgbControllerOptions = {}, timeouts = { POST: 1000, PUT: 1000 }): Promise<{ provider: AsusRestProvider; rgb: RgbController }> {
		server = createServer((request, response) => {
			let body = "";
			request.on("data", (chunk) => (body += chunk));
			request.on("end", () => {
				calls.push({ body, method: request.method!, path: request.url! });
				const result = reply(request.method!, response);
				if (result !== undefined) response.end(JSON.stringify({ result }));
			});
		});
		await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
		const log = (message: string): void => void logs.push(message);
		const provider = new AsusRestProvider(`http://127.0.0.1:${(server.address() as AddressInfo).port}/AuraSDK`, timeouts, log);
		const rgb = new RgbController(provider, { log, minIntervalMs: 0, servicePollMs: 1, ...options });
		// Most scenarios send on every turn; previews have their own tests.
		rgb.live = true;
		return { provider, rgb };
	}

	const methods = (): string[] => calls.map(({ method }) => method);
	const devices = (index: number): string[] => JSON.parse(calls[index]!.body).data.map((entry: { device: string }) => entry.device);
	const colors = (): string[] => calls.filter(({ method }) => method === "PUT").map(({ body }) => JSON.parse(body).data[0].color as string);

	it("previews without sending and applies on confirmation, connecting first", async () => {
		const { rgb } = await setup();
		rgb.live = false;
		expect(await rgb.adjust("hue", 120)).toBe(false);
		expect(rgb.snapshot).toMatchObject({ hex: "#00FF00", pending: true, state: "disconnected", targetHex: "#FF0000" });
		expect(calls).toEqual([]);
		expect(await rgb.apply()).toBe(true);
		expect(methods()).toEqual(["POST", "PUT"]);
		expect(rgb.snapshot).toMatchObject({ accepted: true, pending: false, sentHex: "#00FF00" });
	});

	it("never sends a preview when connecting on its own", async () => {
		const { rgb } = await setup();
		rgb.live = false;
		void rgb.adjust("hue", 120);
		await rgb.connect();
		expect(colors()).toEqual(["255"]);
		expect(rgb.snapshot).toMatchObject({ hex: "#00FF00", pending: true, sentHex: "#FF0000" });
	});

	it("reports success even if a dial turns while the command is on its way", async () => {
		const { rgb } = await setup();
		await rgb.connect();
		rgb.live = false;
		const applying = rgb.applyRgb({ red: 0, green: 0, blue: 255 });
		void rgb.adjust("hue", 30);
		expect(await applying).toBe(true);
		expect(rgb.snapshot.pending).toBe(true);
	});

	it("opens another session once when a press finds the old one lost", async () => {
		let lost = false;
		const { rgb } = await setup((method) => {
			if (method === "POST") lost = false;
			return lost ? "5" : "0";
		});
		await rgb.connect();
		calls.length = 0;
		lost = true;
		expect(await rgb.applyRgb(RED)).toBe(true);
		expect(methods()).toEqual(["PUT", "POST", "PUT"]);
	});

	it("repeats the accepted color only when idle, without logging or touching the preview", async () => {
		const onAccepted = vi.fn();
		const { rgb } = await setup(undefined, { onAccepted });
		await rgb.keepAlive(0);
		expect(calls).toEqual([]);
		await rgb.connect();
		rgb.live = false;
		void rgb.adjust("hue", 120);
		calls.length = 0;
		logs.length = 0;
		await rgb.keepAlive(60_000);
		expect(calls).toEqual([]);
		await rgb.keepAlive(0);
		expect(colors()).toEqual(["255"]);
		expect(logs).toEqual([]);
		expect(onAccepted).toHaveBeenCalledOnce();
		expect(rgb.snapshot).toMatchObject({ hex: "#00FF00", pending: true, state: "connected" });
	});

	it("reports a service that fails while the session is kept open", async () => {
		let code = "0";
		const { rgb } = await setup(() => code);
		await rgb.connect();
		code = "5";
		await rgb.keepAlive(0);
		expect(rgb.snapshot.state).toBe("acquisitionError");
		expect(logs.some((line) => line.includes("result 5 RESULT_NOT_INIT"))).toBe(true);
		expect(logs.some((line) => line.includes("automatic color repeat failed after 0 accepted"))).toBe(true);
	});

	it("acquires once and applies BGR values to every category in one command", async () => {
		const { rgb } = await setup();
		expect(await Promise.all([rgb.applyRgb({ red: 255, green: 100, blue: 0 }), rgb.connect(), rgb.connect()])).toEqual([true, true, true]);
		await rgb.connect();
		expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /AuraSDK", "PUT /AuraSDK/AuraDevice"]);
		expect(JSON.parse(calls[0]!.body)).toEqual({ category: "SDK" });
		expect(devices(1)).toEqual(["Motherboard", "Motherboard_LED_Strip", "VGA", "Dram"]);
		expect(colors()).toEqual(["25855"]);
		expect(rgb.snapshot).toMatchObject({ state: "connected", accepted: true, resumed: false });
	});

	it("resumes a session left open by a previous run only after a color is accepted", async () => {
		const { rgb } = await setup((method) => (method === "POST" ? "13" : "0"));
		expect(await rgb.connect()).toBe(true);
		expect(methods().slice(0, 2)).toEqual(["POST", "PUT"]);
		expect(rgb.snapshot).toMatchObject({ state: "connected", resumed: true, accepted: true });
		expect(logs.some((line) => line.includes("result 13 RESULT_CATEGORY_REDEFINED"))).toBe(true);
	});

	it.each(["5", "15"])("reports code 13 as a failure when the open session answers %s", async (code) => {
		const { rgb } = await setup((method) => (method === "POST" ? "13" : code));
		expect(await rgb.connect()).toBe(false);
		expect(methods()).toEqual(["POST", "PUT"]);
		expect(rgb.snapshot).toMatchObject({ state: "acquisitionError", accepted: false });
		expect(rgb.snapshot.lastError).toContain("RESULT_CATEGORY_REDEFINED");
	});

	it("does not send a color when acquisition is refused, and allows another attempt", async () => {
		let code = "2";
		const { rgb } = await setup((method) => (method === "POST" ? code : "0"));
		expect(await rgb.connect()).toBe(false);
		expect(methods()).toEqual(["POST"]);
		expect(rgb.snapshot.state).toBe("acquisitionError");
		code = "0";
		expect(await rgb.connect()).toBe(true);
		expect(rgb.snapshot.lastError).toBeUndefined();
	});

	it("does not call the API when the service is stopped", async () => {
		const { rgb } = await setup(undefined, { readService: async () => ({ name: "GameSDK Service", state: "stopped" }) });
		expect(await rgb.connect()).toBe(false);
		expect(rgb.snapshot.state).toBe("serviceUnavailable");
		expect(calls).toEqual([]);
	});

	it.each<[string, Reply, string]>([
		["HTTP failure", (_method, response): undefined => void response.writeHead(500).end(), "communicationError"],
		["invalid JSON", (_method, response): undefined => void response.end("x"), "communicationError"],
		["dropped connection", (_method, response): undefined => void response.destroy(), "communicationError"],
		["timeout", (): undefined => undefined, "unknown"],
	])("distinguishes %s during acquisition", async (_name, reply, state) => {
		const { rgb } = await setup(reply, {}, { POST: 100, PUT: 100 });
		expect(await rgb.connect()).toBe(false);
		expect(rgb.snapshot.state).toBe(state);
		expect(methods()).toEqual(["POST"]);
	});

	it("recovers without restarting the plugin after the service crashes on a command", async () => {
		let service: ServiceStatus = { name: "GameSDK Service", pid: 1, state: "running" };
		let crash = false;
		const { rgb } = await setup((_method, response) => {
			if (!crash) return "0";
			response.destroy();
			return undefined;
		}, { readService: async () => service });
		await rgb.connect();
		crash = true;
		const turns = Array.from({ length: 23 }, () => rgb.adjust("hue", 5));
		service = { name: "GameSDK Service", state: "stopped" };
		expect(await Promise.all(turns)).toEqual(turns.map(() => false));
		await vi.waitFor(() => expect(rgb.snapshot.state).toBe("serviceUnavailable"));
		expect(calls).toHaveLength(3);

		crash = false;
		service = { name: "GameSDK Service", pid: 2, state: "running" };
		await rgb.checkService();
		expect(rgb.snapshot.state).toBe("disconnected");
		expect(await rgb.connect()).toBe(true);
	});

	it.each<[string, ServiceStatus]>([
		["stopped", { name: "GameSDK Service", state: "stopped" }],
		["restarted", { name: "GameSDK Service", pid: 2, state: "running" }],
	])("notices an idle session lost because the service %s", async (_name, after) => {
		let service: ServiceStatus = { name: "GameSDK Service", pid: 1, state: "running" };
		const { rgb } = await setup(undefined, { readService: async () => service });
		await rgb.connect();
		await rgb.checkService();
		expect(rgb.snapshot.state).toBe("connected");
		service = after;
		await rgb.checkService();
		expect(rgb.snapshot).toMatchObject({ state: "serviceUnavailable", accepted: false });
	});

	it("collapses fast turns into the newest color and skips unchanged ones", async () => {
		const { rgb } = await setup(undefined, { minIntervalMs: 20 });
		await rgb.connect();
		calls.length = 0;
		await Promise.all(Array.from({ length: 20 }, () => rgb.adjust("hue", 5)));
		expect(calls.length).toBeLessThan(5);
		const { blue, green, red } = rgb.snapshot.rgb;
		expect(colors().at(-1)).toBe(String((blue << 16) | (green << 8) | red));

		await rgb.adjust("value", 100);
		calls.length = 0;
		await rgb.adjust("value", 2);
		expect(calls).toEqual([]);
		await rgb.apply();
		expect(calls).toHaveLength(1);
	});

	it("does not lose a color chosen while acquiring", async () => {
		const { rgb } = await setup();
		const connecting = rgb.connect();
		await rgb.applyRgb(RED);
		await connecting;
		expect(colors()).toEqual(["255"]);
	});

	it("keeps the hue at zero saturation and brightness and wraps around", async () => {
		const { rgb } = await setup();
		rgb.restore({ hue: 200, saturation: 50, value: 50 });
		void rgb.adjust("saturation", -500);
		void rgb.adjust("value", -500);
		void rgb.adjust("saturation", 100);
		void rgb.adjust("value", 100);
		expect(rgb.snapshot.hsv).toEqual({ hue: 200, saturation: 100, value: 100 });
		void rgb.adjust("hue", -205);
		expect(rgb.snapshot.hsv.hue).toBe(355);
	});

	it("restores a valid color unless the user already changed it", async () => {
		const { rgb } = await setup();
		rgb.restore({ hue: 10, saturation: 20, value: 30 });
		rgb.restore({ hue: 999, saturation: 20, value: 30 });
		rgb.restore("bad");
		expect(rgb.snapshot.hsv).toEqual({ hue: 10, saturation: 20, value: 30 });
		void rgb.adjust("hue", 5);
		rgb.restore({ hue: 90, saturation: 20, value: 30 });
		expect(rgb.snapshot.hsv.hue).toBe(15);
	});

	it("never overlaps commands and stops the queue after a failure", async () => {
		let active = 0;
		let overlapped = false;
		let fail = false;
		const { rgb } = await setup((_method, response) => {
			overlapped ||= active++ > 0;
			setTimeout(() => {
				active--;
				response.end(JSON.stringify({ result: fail ? "4" : "0" }));
			}, 10);
			return undefined;
		});
		await rgb.connect();
		await Promise.all([rgb.adjust("hue", 5), rgb.adjust("value", -5), rgb.show(RED)]);
		expect(overlapped).toBe(false);

		calls.length = 0;
		fail = true;
		await Promise.allSettled([rgb.adjust("hue", 5), rgb.adjust("value", -5), rgb.show({ red: 0, green: 0, blue: 255 })]);
		expect(calls).toHaveLength(1);
		expect(rgb.snapshot.state).toBe("communicationError");
	});

	describe("stuck service", () => {
		let wait = 0;
		const timed = (post = "13"): Reply => (method, response): undefined => {
			setTimeout(() => response.end(JSON.stringify({ result: method === "POST" ? post : "0" })), method === "PUT" ? wait : 0);
		};

		it("learns the normal time, then stops claiming a color the service only pretends to apply", async () => {
			const onAccepted = vi.fn();
			const onNormalTime = vi.fn();
			wait = 200;
			const { rgb } = await setup(timed(), { onAccepted, onNormalTime });
			await rgb.connect();
			for (let press = 0; press < 4; press++) await rgb.applyRgb(RED);
			expect(onNormalTime).toHaveBeenCalledOnce();
			expect(onNormalTime.mock.calls[0]![0]).toBeGreaterThanOrEqual(190);
			expect(rgb.snapshot).toMatchObject({ accepted: true, stuck: false });

			onAccepted.mockClear();
			wait = 0;
			calls.length = 0;
			expect(await rgb.applyRgb(RED)).toBe(false);
			expect(methods()).toEqual(["PUT", "PUT", "PUT"]);
			expect(rgb.snapshot).toMatchObject({ accepted: false, sentHex: undefined, state: "connected", stuck: true });
			expect(onAccepted).not.toHaveBeenCalled();

			wait = 200;
			expect(await rgb.applyRgb(RED)).toBe(true);
			expect(rgb.snapshot).toMatchObject({ accepted: true, stuck: false });
		});

		it("notices it right after resuming an old session, and recovers with a new one", async () => {
			wait = 0;
			let service: ServiceStatus = { name: "GameSDK Service", pid: 1, state: "running" };
			let post = "13";
			const { rgb } = await setup((method, response) => timed(post)(method, response), { readService: async () => service });
			rgb.restoreNormalTime(1000);
			expect(await rgb.connect()).toBe(false);
			expect(rgb.snapshot).toMatchObject({ resumed: true, stuck: true });

			service = { ...service, pid: 2 };
			await rgb.checkService();
			expect(rgb.snapshot).toMatchObject({ state: "serviceUnavailable", stuck: false });
			await rgb.checkService();
			post = "0";
			wait = 220;
			expect(await rgb.connect()).toBe(true);
			expect(rgb.snapshot).toMatchObject({ accepted: true, stuck: false });
		});

		it("restarts the service only by a press after the warning, then applies the pressed color", async () => {
			wait = 0;
			let post = "13";
			let approve: (approved: boolean) => void = () => {};
			const restartService = vi.fn(() => new Promise<boolean>((resolve) => (approve = resolve)));
			const { rgb } = await setup((method, response) => timed(post)(method, response), { restartService });
			rgb.restoreNormalTime(1000);
			await rgb.connect();
			await rgb.adjust("hue", 5);
			await rgb.keepAlive(0);
			expect(rgb.snapshot.stuck).toBe(true);
			expect(restartService).not.toHaveBeenCalled();

			const refused = rgb.applyRgb(RED);
			await vi.waitFor(() => expect(rgb.snapshot.restarting).toBe(true));
			approve(false);
			expect(await refused).toBe(false);
			expect(rgb.snapshot).toMatchObject({ restarting: false, stuck: true });

			const presses = [rgb.applyRgb(RED)];
			await vi.waitFor(() => expect(rgb.snapshot.restarting).toBe(true));
			presses.push(rgb.applyRgb({ red: 0, green: 0, blue: 255 }));
			post = "0";
			wait = 220;
			approve(true);
			expect(await Promise.all(presses)).toEqual([true, true]);
			expect(restartService).toHaveBeenCalledTimes(2);
			expect(colors().at(-1)).toBe("16711680");
			expect(rgb.snapshot).toMatchObject({ accepted: true, stuck: false });
		});

		it("does not restart on the press that discovers the problem", async () => {
			wait = 200;
			const restartService = vi.fn(async () => true);
			const { rgb } = await setup(timed(), { restartService });
			rgb.restoreNormalTime(200);
			await rgb.connect();
			wait = 0;
			expect(await rgb.applyRgb(RED)).toBe(false);
			expect(restartService).not.toHaveBeenCalled();
		});

		it("offers to start a stopped service on the press after the warning", async () => {
			let service: ServiceStatus = { name: "GameSDK Service", state: "stopped" };
			const restartService = vi.fn(async () => {
				service = { name: "GameSDK Service", pid: 3, state: "running" };
				return true;
			});
			const { rgb } = await setup(undefined, { readService: async () => service, restartService });
			expect(await rgb.applyRgb(RED)).toBe(false);
			expect(restartService).not.toHaveBeenCalled();
			expect(await rgb.applyRgb(RED)).toBe(true);
			expect(restartService).toHaveBeenCalledOnce();
		});

		it("raises no alarm on a new session, one odd answer or an unknown normal time", async () => {
			wait = 0;
			const onNormalTime = vi.fn();
			const { rgb } = await setup(timed("0"), { onNormalTime });
			await rgb.connect();
			for (let press = 0; press < 6; press++) await rgb.applyRgb(RED);
			expect(rgb.snapshot.stuck).toBe(false);
			expect(onNormalTime).not.toHaveBeenCalled();

			rgb.restoreNormalTime(5);
			rgb.restoreNormalTime("bad");
			rgb.restoreNormalTime(1000);
			let puts = 0;
			server!.prependListener("request", () => (wait = ++puts === 1 ? 0 : 220));
			expect(await rgb.applyRgb(RED)).toBe(true);
			expect(puts).toBe(2);
		});

		it("forgets the normal time when a new session is fast from the start", async () => {
			wait = 0;
			const onNormalTime = vi.fn();
			const { rgb } = await setup(timed("0"), { onNormalTime });
			rgb.restoreNormalTime(1000);
			expect(await rgb.connect()).toBe(true);
			expect(onNormalTime).toHaveBeenCalledExactlyOnceWith(undefined);
			expect(rgb.snapshot.stuck).toBe(false);
		});
	});
});
