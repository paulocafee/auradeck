import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Starts the bundled bridge, when present. It exits on its own when this process ends.
 * @param log Receives startup failures.
 */
export function startAsusBridge(log: (message: string) => void): void {
	const executable = fileURLToPath(new URL("./aura-bridge/AuraDeck.AsusBridge.exe", import.meta.url));

	if (process.platform !== "win32" || !existsSync(executable)) {
		log("ASUS bridge executable not bundled; run npm run build:bridge");
		return;
	}

	spawn(executable, ["--parent-pid", String(process.pid)], { stdio: "ignore", windowsHide: true })
		.on("error", (error) => log(`Unable to start ASUS bridge: ${error.message}`))
		.unref();
}
