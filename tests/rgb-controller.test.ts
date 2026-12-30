import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ServiceStatus } from "../src/controllers/asus-bridge-client.js";
import { CategoryDiagnostic } from "../src/controllers/category-diagnostic.js";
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
		return { provider, rgb: new RgbController(provider, { log, minIntervalMs: 0, servicePollMs: 1, ...options }) };
	}

	const methods = (): string[] => calls.map(({ method }) => method);
	const devices = (index: number): string[] => JSON.parse(calls[index]!.body).data.map((entry: { device: string }) => entry.device);
	const colors = (): string[] => calls.filter(({ method }) => method === "PUT").map(({ body }) => JSON.parse(body).data[0].color as string);

	it("keeps colors local until the user connects", async () => {
		const { rgb } = await setup();
		expect(await rgb.applyRgb(RED)).toBe(false);
		expect(rgb.snapshot).toMatchObject({ hex: "#FF0000", accepted: false, simulated: false, state: "disconnected" });
		expect(calls).toEqual([]);
	});

	it("acquires once and applies BGR values to the normal categories", async () => {
		const { rgb } = await setup();
		await rgb.applyRgb({ red: 255, green: 100, blue: 0 });
		expect(await Promise.all([rgb.connect(), rgb.connect()])).toEqual([true, true]);
		await rgb.connect();
		expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /AuraSDK", "PUT /AuraSDK/AuraDevice"]);
		expect(JSON.parse(calls[0]!.body)).toEqual({ category: "SDK" });
		expect(devices(1)).toEqual(["Motherboard", "VGA", "Dram"]);
		expect(colors()).toEqual(["25855"]);
		expect(rgb.snapshot).toMatchObject({ state: "connected", accepted: true, resumed: false });
	});

	it("adds the header category only when enabled", async () => {
		const { provider, rgb } = await setup();
		provider.includeHeaders = true;
		await rgb.connect();
		expect(devices(1)).toEqual(["Motherboard", "VGA", "Dram", "Motherboard_LED_Strip"]);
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

	it.each(["Motherboard", "Motherboard_LED_Strip", "VGA", "Dram"])("tests only %s after explicit confirmation", async (category) => {
		const { rgb } = await setup();
		const diagnostic = new CategoryDiagnostic(rgb);
		expect(() => diagnostic.prepare(category, "#FF6400")).toThrow("Conecte");
		await rgb.connect();
		calls.length = 0;
		const { token } = diagnostic.prepare(category, "#FF6400");
		expect(calls).toHaveLength(0);
		expect((await diagnostic.confirm(token)).response).toContain("result 0");
		expect(JSON.parse(calls[0]!.body).data).toEqual([{ device: category, range: "all", color: "25855", apply: "true" }]);
		await expect(diagnostic.confirm(token)).rejects.toThrow("inválida");
		expect(calls).toHaveLength(1);
		// The shared color is no longer known to be on every device.
		expect(rgb.snapshot).toMatchObject({ state: "connected", accepted: false });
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
		await Promise.all([rgb.diagnoseCategory("VGA", RED), rgb.adjust("hue", 5), rgb.diagnoseCategory("Dram", RED)]);
		expect(overlapped).toBe(false);

		calls.length = 0;
		fail = true;
		await Promise.allSettled([rgb.diagnoseCategory("VGA", RED), rgb.adjust("hue", 5), rgb.diagnoseCategory("Dram", RED)]);
		expect(calls).toHaveLength(1);
		expect(rgb.snapshot.state).toBe("communicationError");
	});

	it("rejects expired or invalid confirmations without sending", async () => {
		const { rgb } = await setup();
		await rgb.connect();
		calls.length = 0;
		const diagnostic = new CategoryDiagnostic(rgb);
		expect(() => diagnostic.prepare("other", "#FF0000")).toThrow("Categoria inválida");
		expect(() => diagnostic.prepare("VGA", "red")).toThrow();
		const { token } = diagnostic.prepare("VGA", "#FF0000");
		vi.useFakeTimers();
		try {
			vi.advanceTimersByTime(30_001);
			await expect(diagnostic.confirm(token)).rejects.toThrow("expirada");
		} finally {
			vi.useRealTimers();
		}
		expect(calls).toHaveLength(0);
	});
});
