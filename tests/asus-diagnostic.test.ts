import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { DiagnosticController, type DiagnosticMessage } from "../src/controllers/diagnostic-controller.js";

type Request = { method: string; token?: string };

describe.runIf(process.platform === "win32")("ASUS diagnostic controller", () => {
	let server: Server | undefined;
	let counter = 0;

	afterEach(async () => {
		await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
		server = undefined;
	});

	async function setup(requests: Request[]): Promise<{ controller: DiagnosticController; sent: DiagnosticMessage[] }> {
		const name = `auradeck.diagnostic.vitest.${process.pid}.${++counter}`;
		let reads = 0;
		server = createServer((socket) => {
			socket.on("error", () => socket.destroy());
			socket.once("data", (data) => {
				const request = JSON.parse(data.toString()) as Request & { id: string };
				requests.push({ method: request.method, ...(request.token ? { token: request.token } : {}) });
				const results: Record<string, object> = {
					diagnosticEnumerate: { state: "running" },
					getDiagnosticReport: { state: ["running", "timedOut"][reads++] ?? "completed" },
					getStatus: { sdk: { version: "3.0" }, service: { name: "LightingService", state: "running" } },
					prepareDiagnostic: { token: "abc", warning: "aviso" },
				};
				socket.end(`${JSON.stringify({ id: request.id, ok: true, result: results[request.method] })}\n`);
			});
		});
		await new Promise<void>((resolve) => server?.listen(`\\\\.\\pipe\\${name}`, resolve));
		return { controller: new DiagnosticController(name, 1), sent: [] };
	}

	it("never starts a diagnostic for status, report or warning requests", async () => {
		const requests: Request[] = [];
		const { controller, sent } = await setup(requests);

		for (const command of ["status", "report", "prepare", "unknown"]) {
			await controller.handle({ command }, async (message) => void sent.push(message));
		}

		expect(requests.map((r) => r.method)).toEqual(["getStatus", "getDiagnosticReport", "prepareDiagnostic"]);
		expect(sent.map((m) => m.event)).toEqual(["status", "report", "warning"]);
	});

	it("runs once with the confirmed token and follows progress until completion", async () => {
		const requests: Request[] = [];
		const { controller, sent } = await setup(requests);

		await controller.handle({ command: "run", token: "abc" }, async (message) => void sent.push(message));

		expect(requests.filter((r) => r.method === "diagnosticEnumerate")).toEqual([
			{ method: "diagnosticEnumerate", token: "abc" },
		]);
		expect(sent.at(-1)).toEqual({ event: "report", report: { state: "completed" } });
	});
});
