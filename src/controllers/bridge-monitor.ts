import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { requestBridgeStatus, type BridgeStatus, type ServiceStatus } from "./asus-bridge-client.js";

const MAX_RESTARTS = 3;
const RESTART_DELAY_MS = 5000;

/**
 * Runs the bundled bridge, which exits on its own when this process ends.
 * The pipe name is unique per run, so an older instance can never answer for this one.
 */
export class BridgeMonitor {
	private readonly pipeName = `auradeck.${process.pid}.${randomUUID()}`;
	private restarts = 0;

	public constructor(
		private readonly log: (message: string) => void,
		private readonly executable = fileURLToPath(new URL("./aura-bridge/AuraDeck.AsusBridge.exe", import.meta.url)),
	) {}

	/**
	 * Reads the GameSDK Service state.
	 * @returns Its status, or undefined when it cannot be determined.
	 */
	public async readGameService(): Promise<ServiceStatus | undefined> {
		try {
			const service = (await this.status()).services.find(({ name }) => name === "GameSDK Service");
			return service?.state === "unknown" ? undefined : service;
		} catch {
			return undefined;
		}
	}

	public start(): void {
		if (process.platform !== "win32" || !existsSync(this.executable)) {
			this.log("Bridge não encontrada; execute npm run build:bridge");
			return;
		}
		let ended = false;
		const onEnd = (reason: string): void => {
			if (ended) return;
			ended = true;
			this.log(`Bridge encerrada: ${reason}`);
			if (this.restarts++ < MAX_RESTARTS) {
				setTimeout(() => this.start(), RESTART_DELAY_MS).unref();
			}
		};
		spawn(this.executable, ["--parent-pid", String(process.pid), "--pipe", this.pipeName], { stdio: "ignore", windowsHide: true })
			.on("error", (error) => onEnd(error.message))
			.on("exit", (code) => onEnd(`código ${code}`))
			.unref();
	}

	public status(): Promise<BridgeStatus> {
		return requestBridgeStatus(this.pipeName);
	}
}
