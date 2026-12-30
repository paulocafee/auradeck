import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { RgbController } from "../src/controllers/rgb-controller.js";
import { AuraLab } from "../src/lab/aura-lab.js";
import { SimulatedRgbProvider } from "../src/rgb/simulated-rgb-provider.js";
import type { RgbColor } from "../src/utils/color.js";

describe.runIf(process.platform === "win32")("Aura lab", () => {
	let server: Server | undefined;
	let directory: string | undefined;

	afterEach(async () => {
		await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
		server = undefined;
		if (directory) {
			await rm(directory, { force: true, recursive: true });
		}
	});

	it("only reads from the bridge and never labels a prototype as real control", async () => {
		const methods: string[] = [];
		const name = `auradeck.lab.vitest.${process.pid}`;
		server = createServer((socket) => {
			socket.on("error", () => socket.destroy());
			socket.once("data", (data) => {
				const { id, method } = JSON.parse(data.toString()) as { id: string; method: string };
				methods.push(method);
				const results: Record<string, object> = {
					getDiagnosticReport: {
						devices: [{ name: "Vga 1", type: "gpu", ledCount: 4 }],
						startedAt: "2026-01-01T00:00:00Z",
					},
					getStatus: { controlAcquired: true, sdk: { version: "3.0" }, service: { name: "S", state: "running" } },
				};
				socket.end(`${JSON.stringify({ id, ok: true, result: results[method] })}\n`);
			});
		});
		await new Promise<void>((resolve) => server?.listen(`\\\\.\\pipe\\${name}`, resolve));

		directory = await mkdtemp(join(tmpdir(), "auradeck-lab-"));
		const reportPath = join(directory, "lab-report.json");
		const device = { colors: ["#FF0000"], ledCount: 1, name: "Mainboard", type: "0x10000" };
		await writeFile(
			reportPath,
			JSON.stringify({
				activeProfile: {
					devices: [
						{ ...device, scene: "S0", scope: "Group" },
						{ ...device, scene: "Non-S0", scope: "Group" },
					],
				},
				experiments: [],
				generatedAt: "2026-01-01",
				inventory: { files: [], total: 1 },
			}),
		);

		const rgb = new RgbController(new SimulatedRgbProvider(), {
			simulated: false,
			connect: async (): Promise<void> => {},
			getColor: async (): Promise<RgbColor> => ({ red: 0, green: 0, blue: 0 }),
			setColor: async (color): Promise<RgbColor> => color,
			setCategoryColor: async (): Promise<void> => {},
		}, 0);
		const lab = new AuraLab(rgb, name, reportPath);
		const snapshot = await lab.snapshot();

		expect(methods.sort()).toEqual(["getDiagnosticReport", "getStatus"]);
		expect(snapshot).toMatchObject({ bridgeControlAcquired: true, restState: "simulation" });
		expect(snapshot.sections.map((s) => [s.id, s.mode, s.devices.length])).toEqual([
			["auraSdk", "readOnly", 1],
			["xmlProfile", "localExperiment", 1],
			["globalControl", "readOnly", 0],
			["simulated", "simulation", 0],
		]);
		await rgb.connect();
		const connected = await lab.snapshot();
		expect(connected).toMatchObject({ bridgeControlAcquired: true, restState: "real" });
		expect(connected.sections.find((section) => section.id === "simulated")?.mode).toBe("realControl");
	});

	it("stays usable without bridge or profile analysis", async () => {
		const lab = new AuraLab(new RgbController(new SimulatedRgbProvider()), "auradeck.lab.missing", "missing.json");

		const snapshot = await lab.snapshot();

		expect(snapshot.bridge).toBe("indisponível");
		expect(snapshot.bridgeControlAcquired).toBeNull();
		expect(snapshot.sections.every((s) => s.devices.length === 0)).toBe(true);
	});
});
