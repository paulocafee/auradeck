import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RgbController } from "../src/controllers/rgb-controller.js";
import { CategoryDiagnostic } from "../src/controllers/category-diagnostic.js";
import { AsusRestProvider } from "../src/rgb/asus-rest-provider.js";
import { SimulatedRgbProvider } from "../src/rgb/simulated-rgb-provider.js";

// Every request goes to a local fake: tests must never reach the ASUS service.
describe("ASUS REST provider and shared state", () => {
	let server: Server | undefined;
	const calls: { body: string; method: string | undefined; path: string | undefined }[] = [];

	afterEach(async () => {
		calls.length = 0;
		await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
		server = undefined;
	});

	async function serve(result: (method: string) => string = () => "0", delay = 0): Promise<AsusRestProvider> {
		server = createServer((request, response) => {
			let body = "";
			request.on("data", (chunk) => (body += chunk));
			request.on("end", () => {
				calls.push({ body, method: request.method, path: request.url });
				setTimeout(() => response.end(JSON.stringify({ result: result(request.method!) })), delay);
			});
		});
		await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
		return new AsusRestProvider(`http://127.0.0.1:${(server!.address() as AddressInfo).port}/AuraSDK`);
	}

	const puts = (): string[] =>
		calls.filter((call) => call.method === "PUT").map((call) => JSON.parse(call.body).data[0].color as string);

	it("sends nothing to the service before the user connects", async () => {
		const real = await serve();
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);

		const snapshot = await rgb.applyRgb({ red: 255, green: 100, blue: 0 });

		expect(snapshot).toMatchObject({ hex: "#FF6400", simulated: true, state: "simulation" });
		expect(calls).toEqual([]);
	});

	it("acquires and applies BGR values to internal categories without release", async () => {
		const real = await serve();
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.applyRgb({ red: 255, green: 100, blue: 0 });

		await rgb.connect();
		expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
			"POST /AuraSDK",
			"PUT /AuraSDK/AuraDevice",
		]);
		expect(JSON.parse(calls[1]!.body).data.map((entry: { device: string }) => entry.device)).toEqual([
			"Motherboard",
			"VGA",
			"Dram",
		]);
		expect(puts()).toEqual(["25855"]);
		expect(rgb.snapshot).toMatchObject({ state: "real", accepted: true });
	});

	it("collapses fast dial turns into the newest color", async () => {
		const real = await serve();
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 20);
		await rgb.connect();
		calls.length = 0;

		await Promise.all(Array.from({ length: 20 }, () => rgb.adjust("hue", 5)));

		expect(puts().length).toBeLessThan(5);
		expect(puts().at(-1)).toBe(String((rgb.snapshot.rgb.blue << 16) | (rgb.snapshot.rgb.green << 8) | rgb.snapshot.rgb.red));
	});

	it("keeps the hue while saturation and brightness reach zero", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		await rgb.applyHsv({ hue: 200, saturation: 50, value: 50 });

		await rgb.adjust("saturation", -500);
		await rgb.adjust("value", -500);
		await rgb.adjust("saturation", 100);
		await rgb.adjust("value", 100);

		expect(rgb.snapshot.hsv).toEqual({ hue: 200, saturation: 100, value: 100 });
		expect((await rgb.adjust("hue", -205)).hsv.hue).toBe(355);
	});

	it("falls back on a failed write and requires recovery before a new session", async () => {
		let accept = true;
		const real = await serve((method) => (method === "PUT" && !accept ? "5" : "0"));
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.connect();
		accept = false;

		await expect(rgb.adjust("hue", 5)).rejects.toThrow("conecte novamente");
		expect(rgb.snapshot).toMatchObject({ simulated: true, state: "error" });

		accept = true;
		await expect(rgb.connect()).rejects.toThrow("Aquisição incerta");
		const restarted = new RgbController(new SimulatedRgbProvider(), real, 0);
		await restarted.connect();
		expect(restarted.snapshot).toMatchObject({ simulated: false, state: "real", message: undefined });
	});

	it("does not send DELETE and ignores duplicate acquisition", async () => {
		const real = await serve();
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);

		await Promise.all([rgb.connect(), rgb.connect(), rgb.connect()]);
		await rgb.connect();

		expect(calls.map((call) => call.method)).toEqual(["POST", "PUT"]);
		expect("disconnect" in real).toBe(false);
	});

	it("reports a timed out acquisition and does not apply a color", async () => {
		await serve(() => "0", 500);
		const real = new AsusRestProvider(`http://127.0.0.1:${(server!.address() as AddressInfo).port}/AuraSDK`, { POST: 100, PUT: 100 });
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await expect(rgb.connect()).rejects.toThrow("não respondeu");
		expect(rgb.snapshot).toMatchObject({ state: "error", accepted: false });
		expect(real.acquisitionMs).toBeGreaterThanOrEqual(0);
		await expect(rgb.connect()).rejects.toThrow("Aquisição incerta");
		expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
	});

	it("does not lose color changes made while acquiring", async () => {
		const real = await serve();
		const originalConnect = real.connect.bind(real);
		let release!: () => void;
		const barrier = new Promise<void>((resolve) => { release = resolve; });
		vi.spyOn(real, "connect").mockImplementation(async () => { await barrier; await originalConnect(); });
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		const connecting = rgb.connect();
		await rgb.applyRgb({ red: 255, green: 0, blue: 0 });
		release();
		await connecting;
		expect(puts()).toEqual(["255"]);
	});

	it.each(["Motherboard", "Motherboard_LED_Strip", "VGA", "Dram"])(
		"requires explicit confirmation and sends only %s",
		async (category) => {
			const real = await serve();
			const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
			const diagnostic = new CategoryDiagnostic(rgb);
			expect(() => diagnostic.prepare(category, "#FF6400")).toThrow("Conecte");
			expect(calls).toHaveLength(0);
			await rgb.connect();
			calls.length = 0;
			const pending = diagnostic.prepare(category, "#FF6400");
			expect(calls).toHaveLength(0);
			const result = await diagnostic.confirm(pending.token);
			expect(result).toMatchObject({ category, color: "#FF6400", response: expect.stringContaining("result 0") });
			expect(Date.parse(result.time)).not.toBeNaN();
			expect(calls).toHaveLength(1);
			expect(JSON.parse(calls[0]!.body).data).toEqual([{ device: category, range: "all", color: "25855", apply: "true" }]);
			await expect(diagnostic.confirm(pending.token)).rejects.toThrow("inválida");
			expect(calls).toHaveLength(1);
		},
	);

	it("keeps dial updates queued until a category diagnostic completes", async () => {
		const real = await serve();
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.connect();
		calls.length = 0;
		let release!: () => void;
		const barrier = new Promise<void>((resolve) => { release = resolve; });
		const original = real.setCategoryColor.bind(real);
		vi.spyOn(real, "setCategoryColor").mockImplementation(async (category, color) => {
			await barrier;
			await original(category, color);
		});
		const diagnostic = new CategoryDiagnostic(rgb);
		const pending = diagnostic.prepare("Motherboard_LED_Strip", "#FF0000");
		const testing = diagnostic.confirm(pending.token);
		const updating = rgb.applyRgb({ red: 0, green: 0, blue: 255 });
		expect(calls).toHaveLength(0);
		release();
		await Promise.all([testing, updating]);
		expect(calls.map((call) => JSON.parse(call.body).data.map((entry: { device: string }) => entry.device))).toEqual([
			["Motherboard_LED_Strip"],
			["Motherboard", "VGA", "Dram"],
		]);
		expect(rgb.snapshot).toMatchObject({ hex: "#0000FF", accepted: true });
	});

	it("reports category failures and prevents further writes in the uncertain session", async () => {
		let rejectWrite = false;
		const real = await serve((method) => (method === "PUT" && rejectWrite ? "5" : "0"));
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.connect();
		const diagnostic = new CategoryDiagnostic(rgb);
		const pending = diagnostic.prepare("Dram", "#00FF00");
		rejectWrite = true;
		const result = await diagnostic.confirm(pending.token);
		expect(result.response).toContain("Falha");
		expect(rgb.snapshot).toMatchObject({ state: "error", accepted: false });
		expect(() => diagnostic.prepare("Dram", "#00FF00")).toThrow("Conecte");
	});

	it("reports an unavailable service without claiming control", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider(), new AsusRestProvider("http://127.0.0.1:1/AuraSDK"), 0);

		await expect(rgb.connect()).rejects.toThrow("não respondeu");
		expect(rgb.snapshot.state).toBe("error");
	});

	it("allows an explicit retry after a refused TCP connection without a POST reaching the service", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch");
		try {
			fetchMock.mockRejectedValueOnce(new TypeError("fetch failed", { cause: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }) }));
			fetchMock.mockImplementation(async () => new Response('{"result":"0"}', { status: 200 }));
			const rgb = new RgbController(new SimulatedRgbProvider(), new AsusRestProvider("http://127.0.0.1:1/AuraSDK"), 0);
			await expect(rgb.connect()).rejects.toThrow("tente novamente manualmente");
			expect(fetchMock).toHaveBeenCalledTimes(1);
			await rgb.connect();
			expect(fetchMock).toHaveBeenCalledTimes(3);
			expect(rgb.snapshot).toMatchObject({ state: "real", accepted: true });
		} finally {
			fetchMock.mockRestore();
		}
	});

	it("does not apply a color when acquisition is rejected", async () => {
		const real = await serve((method) => method === "POST" ? "5" : "0");
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await expect(rgb.connect()).rejects.toThrow("código 5");
		expect(calls.map((call) => call.method)).toEqual(["POST"]);
		expect(rgb.snapshot).toMatchObject({ state: "error", accepted: false });
	});

	it("reports category redefinition without claiming control and allows only an explicit retry", async () => {
		let code = "13";
		const real = await serve((method) => method === "POST" ? code : "0");
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await expect(rgb.connect()).rejects.toThrow("RESULT_CATEGORY_REDEFINED");
		expect(rgb.snapshot).toMatchObject({ state: "error", simulated: true, accepted: false });
		expect(calls.map((call) => call.method)).toEqual(["POST"]);
		code = "0";
		await rgb.connect();
		expect(calls.map((call) => call.method)).toEqual(["POST", "POST", "PUT"]);
		expect(rgb.snapshot).toMatchObject({ state: "real", simulated: false, accepted: true });
	});

	it("logs HTTP and aggregate results without claiming individual category success", async () => {
		await serve();
		const messages: string[] = [];
		const url = `http://127.0.0.1:${(server!.address() as AddressInfo).port}/AuraSDK`;
		const real = new AsusRestProvider(url, { POST: 1000, PUT: 1000 }, (message) => messages.push(message));
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.connect();
		expect(messages.some((message) => message.includes("POST") && message.includes(url))).toBe(true);
		expect(messages.some((message) => message.includes("POST: HTTP 200"))).toBe(true);
		expect(messages.some((message) => message.includes("POST: result 0 (aceito)"))).toBe(true);
		expect(messages.some((message) => message.includes("tentativa=") && message.includes('body={"category":"SDK"}'))).toBe(true);
		expect(messages.some((message) => message.includes('resposta="{\\"result\\":\\"0\\"}"'))).toBe(true);
		expect(messages.some((message) => message.includes("Motherboard, VGA, Dram") && message.includes("resultado individual desconhecido"))).toBe(true);
	});

	it("distinguishes HTTP, invalid response, transport and ASUS errors", async () => {
		const fetchMock = vi.spyOn(globalThis, "fetch");
		try {
			const provider = new AsusRestProvider("http://127.0.0.1:1/AuraSDK");
			fetchMock.mockResolvedValueOnce(new Response('{"reason":"unavailable"}', { status: 503 }));
			await expect(provider.connect()).rejects.toMatchObject({ kind: "http" });
			fetchMock.mockResolvedValueOnce(new Response("not json", { status: 200 }));
			await expect(provider.connect()).rejects.toMatchObject({ kind: "invalid" });
			fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
			await expect(provider.connect()).rejects.toMatchObject({ kind: "transport" });
			fetchMock.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
			await expect(provider.connect()).rejects.toMatchObject({ kind: "timeout" });
			fetchMock.mockResolvedValueOnce(new Response('{"result":"13"}', { status: 200 }));
			await expect(provider.connect()).rejects.toMatchObject({ kind: "asus", resultCode: "13" });
		} finally {
			fetchMock.mockRestore();
		}
	});

	it("rejects expired or invalid category confirmations without sending", async () => {
		const real = await serve();
		const rgb = new RgbController(new SimulatedRgbProvider(), real, 0);
		await rgb.connect();
		calls.length = 0;
		const diagnostic = new CategoryDiagnostic(rgb);
		expect(() => diagnostic.prepare("other", "#FF0000")).toThrow("Categoria inválida");
		expect(() => diagnostic.prepare("VGA", "red")).toThrow();
		const pending = diagnostic.prepare("VGA", "#FF0000");
		vi.useFakeTimers();
		try {
			vi.advanceTimersByTime(30_001);
			await expect(diagnostic.confirm(pending.token)).rejects.toThrow("expirada");
		} finally {
			vi.useRealTimers();
		}
		expect(calls).toHaveLength(0);
	});
});
