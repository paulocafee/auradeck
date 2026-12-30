import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { requestBridge } from "../src/controllers/asus-bridge-client.js";

describe.runIf(process.platform === "win32")("ASUS bridge client", () => {
	let server: Server | undefined;
	let counter = 0;

	afterEach(async () => {
		await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
		server = undefined;
	});

	async function serve(reply: (method: string) => string | undefined): Promise<string> {
		const name = `auradeck.vitest.${process.pid}.${++counter}`;
		server = createServer((socket) => {
			socket.on("error", () => socket.destroy());
			socket.once("data", (data) => {
				const response = reply((JSON.parse(data.toString()) as { method: string }).method);

				if (response !== undefined) {
					socket.end(`${response}\n`);
				}
			});
		});
		await new Promise<void>((resolve) => server?.listen(`\\\\.\\pipe\\${name}`, resolve));
		return name;
	}

	it("returns the typed result", async () => {
		const pipe = await serve((method) => JSON.stringify({ id: method, ok: true, result: { methods: [method] } }));

		await expect(requestBridge("getCapabilities", pipe)).resolves.toEqual({ methods: ["getCapabilities"] });
	});

	it.each([
		["a bridge error", '{"id":"getStatus","ok":false,"error":{"code":"x","message":"falhou"}}', "falhou"],
		["a mismatched id", '{"id":"other","ok":true,"result":{}}', "Invalid"],
		["malformed JSON", "{", "Invalid"],
	])("rejects %s", async (_name, response, message) => {
		const pipe = await serve(() => response);

		await expect(requestBridge("getStatus", pipe)).rejects.toThrow(message);
	});

	it("times out when the bridge does not answer", async () => {
		const pipe = await serve(() => undefined);

		await expect(requestBridge("getStatus", pipe, 100)).rejects.toThrow("timed out");
	});

	it("rejects when the bridge is absent", async () => {
		await expect(requestBridge("getStatus", "auradeck.vitest.absent", 100)).rejects.toThrow();
	});

	it("can request status after a bridge error without changing the RGB session", async () => {
		let ready = false;
		const pipe = await serve((method) => ready
			? JSON.stringify({ id: method, ok: true, result: { service: { state: "running" } } })
			: JSON.stringify({ id: method, ok: false, error: { code: "busy", message: "indisponível" } }));
		await expect(requestBridge("getStatus", pipe)).rejects.toThrow("indisponível");
		ready = true;
		await expect(requestBridge("getStatus", pipe)).resolves.toMatchObject({ service: { state: "running" } });
	});
});
