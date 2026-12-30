import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { requestBridgeStatus } from "../src/controllers/asus-bridge-client.js";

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

	it("returns the service states", async () => {
		const services = [{ name: "GameSDK Service", state: "running", pid: 42 }];
		const pipe = await serve(() => JSON.stringify({ id: "status", ok: true, result: { bridgeVersion: "1", services } }));

		await expect(requestBridgeStatus(pipe)).resolves.toMatchObject({ services });
	});

	it.each([
		["a bridge error", '{"id":"status","ok":false,"error":{"code":"x","message":"falhou"}}', "falhou"],
		["a mismatched id", '{"id":"other","ok":true,"result":{}}', "inválida"],
		["malformed JSON", "{", "inválida"],
	])("rejects %s", async (_name, response, message) => {
		const pipe = await serve(() => response);

		await expect(requestBridgeStatus(pipe)).rejects.toThrow(message);
	});

	it("times out when the bridge does not answer", async () => {
		const pipe = await serve(() => undefined);

		await expect(requestBridgeStatus(pipe, 100)).rejects.toThrow("a tempo");
	});

	it("rejects when the bridge is absent", async () => {
		await expect(requestBridgeStatus("auradeck.vitest.absent", 100)).rejects.toThrow();
	});
});
