import { describe, expect, it, vi } from "vitest";

import { restartGameService, type RunScript } from "../src/controllers/service-restart.js";

// The script is always captured: tests must never touch a Windows service.
describe("restartGameService", () => {
	it("asks Windows for approval, for this service only, and waits for the port", async () => {
		const run = vi.fn<RunScript>(async () => {});
		const isReachable = vi.fn(async () => true).mockResolvedValueOnce(false);
		expect(await restartGameService(isReachable, run)).toBe(true);
		expect(isReachable).toHaveBeenCalledTimes(2);
		const script = run.mock.calls[0]![0];
		expect(script).toContain("-Verb RunAs");
		expect(script).toContain("Restart-Service -Name ''GameSDK Service'' -ErrorAction Stop");
	});

	it("reports a refusal without waiting", async () => {
		const isReachable = vi.fn(async () => true);
		expect(await restartGameService(isReachable, async () => Promise.reject(new Error("refused")))).toBe(false);
		expect(isReachable).not.toHaveBeenCalled();
	});
});
