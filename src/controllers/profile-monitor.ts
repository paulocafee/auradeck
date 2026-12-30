import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export type MonitorDevice = {
	readonly after: readonly string[];
	readonly before: readonly string[];
	readonly changed: number;
	readonly entries: number;
	readonly group: string;
	readonly name: string;
	readonly type: string;
	readonly virtual: boolean;
};

type MonitorFile = "profile" | "script";

type MonitorMessage =
	| {
			readonly comparison: { readonly devices: readonly MonitorDevice[]; readonly leds: readonly unknown[] };
			readonly contentChanged: boolean;
			readonly detectedAt: string;
			readonly file: MonitorFile;
			readonly type: "change" | "state";
			readonly writtenAt: string;
	  }
	| { readonly message: string; readonly type: "error" };

export type ProfileMonitorState = {
	readonly error?: string | undefined;
	readonly files: Partial<
		Record<MonitorFile, { readonly devices: readonly MonitorDevice[]; readonly writtenAt: string }>
	>;
	readonly lastColorChange?:
		| {
				readonly detectedAt: string;
				readonly devices: readonly MonitorDevice[];
				readonly file: MonitorFile;
				readonly ledCount: number;
		  }
		| undefined;
	readonly status: "indisponível" | "monitorando" | "parado";
};

const DEFAULT_COMMAND = fileURLToPath(new URL("./profile-monitor/AuraDeck.ProfileMonitor.exe", import.meta.url));

/**
 * Receives the read-only events of AuraDeck.ProfileMonitor, which exits when its input closes.
 */
export class ProfileMonitor {
	private child: ChildProcess | undefined;
	private current: ProfileMonitorState = { files: {}, status: "parado" };
	private listener: (() => void) | undefined;

	public constructor(
		private readonly command = DEFAULT_COMMAND,
		private readonly args: readonly string[] = ["watch"],
	) {}

	public get state(): ProfileMonitorState {
		return this.current;
	}

	public onUpdate(listener: () => void): void {
		this.listener = listener;
	}

	/**
	 * Starts the monitor process, once.
	 */
	public start(): void {
		if (this.child) {
			return;
		}

		const child = spawn(this.command, [...this.args], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
		this.child = child;
		this.current = { ...this.current, error: undefined, status: "monitorando" };
		createInterface({ input: child.stdout! }).on("line", (line) => this.receive(line));
		child.on("error", (error) => this.ended(child, error.message));
		child.on("close", () => this.ended(child, "O monitor foi encerrado."));
	}

	public stop(): void {
		const child = this.child;
		this.child = undefined;
		this.current = { ...this.current, status: "parado" };
		child?.stdin?.end();
	}

	private ended(child: ChildProcess, error: string): void {
		if (this.child === child) {
			this.child = undefined;
			this.current = { ...this.current, error, status: "indisponível" };
			this.listener?.();
		}
	}

	private receive(line: string): void {
		let message: MonitorMessage;
		try {
			message = JSON.parse(line) as MonitorMessage;
		} catch {
			return;
		}

		if (message.type === "error") {
			this.current = { ...this.current, error: message.message };
		} else {
			const { comparison, detectedAt, file, writtenAt } = message;
			// A rewrite without color changes must not erase the last real change.
			const lastColorChange = comparison.leds.length
				? {
					detectedAt,
					file,
					ledCount: comparison.leds.length,
					devices: comparison.devices.filter((device) => device.changed > 0),
				}
				: this.current.lastColorChange;

			this.current = {
				...this.current,
				lastColorChange,
				files: { ...this.current.files, [file]: { devices: comparison.devices, writtenAt } },
			};
		}

		this.listener?.();
	}
}
