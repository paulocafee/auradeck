import { describe, expect, it } from "vitest";

import { ProfileMonitor } from "../src/controllers/profile-monitor.js";

const device = (changed: number, color: string): object => ({ after: [color], before: ["#0000FF"], changed });

const message = (leds: number, color: string): string =>
	JSON.stringify({
		comparison: { devices: [device(leds, color)], leds: Array.from({ length: leds }) },
		detectedAt: "2026-01-01T00:00:00Z",
		file: "script",
		type: "change",
		writtenAt: "2026-01-01T00:00:00Z",
	});

describe("profile monitor client", () => {
	it("keeps the last color change across rewrites and reports when the process ends", async () => {
		const lines = [message(2, "#FF6400"), "not json", message(0, "#FF6400")];
		const script = `for (const line of ${JSON.stringify(lines)}) console.log(line)`;
		const monitor = new ProfileMonitor(process.execPath, ["-e", script]);

		await new Promise<void>((resolve) => {
			monitor.onUpdate(() => monitor.state.status === "indisponível" && resolve());
			monitor.start();
		});

		expect(monitor.state.lastColorChange).toMatchObject({ file: "script", ledCount: 2 });
		expect(monitor.state.files.script?.devices).toHaveLength(1);
	});
});
