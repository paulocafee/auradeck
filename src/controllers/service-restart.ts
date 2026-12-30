import { execFile } from "node:child_process";
import { join } from "node:path";

const PORT_WAIT_MS = 20_000;
const PORT_POLL_MS = 500;

// Fixed text: nothing from settings or from the user ever reaches this command, which runs as administrator.
const RESTART = "Restart-Service -Name 'GameSDK Service' -ErrorAction Stop";
const SCRIPT = [
	"$ErrorActionPreference = 'Stop'",
	`$arguments = '-NoProfile -NonInteractive -Command "${RESTART.replaceAll("'", "''")}"'`,
	"$process = Start-Process -FilePath \"$PSHOME\\powershell.exe\" -ArgumentList $arguments -Verb RunAs -WindowStyle Hidden -Wait -PassThru",
	"exit $process.ExitCode",
].join("; ");

export type RunScript = (script: string) => Promise<void>;

const runPowerShell: RunScript = (script) => new Promise((resolve, reject) => {
	const executable = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
	execFile(executable, ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true }, (error) => (error ? reject(error) : resolve()));
});

/**
 * Restarts the GameSDK Service, or starts it when stopped. Only for a press by the user: Windows asks for
 * administrator approval every time, and refusing it changes nothing.
 * @param isReachable Whether the ASUS port is open.
 * @param run Runs a PowerShell script; rejects when it fails or the user refuses.
 * @returns Whether the service was restarted and is accepting connections.
 */
export async function restartGameService(isReachable: () => Promise<boolean>, run: RunScript = runPowerShell): Promise<boolean> {
	try {
		await run(SCRIPT);
	} catch {
		return false;
	}
	for (const limit = Date.now() + PORT_WAIT_MS; Date.now() < limit;) {
		if (await isReachable()) {
			return true;
		}
		await new Promise((resolve) => setTimeout(resolve, PORT_POLL_MS));
	}
	return false;
}
