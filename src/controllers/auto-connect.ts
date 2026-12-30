import type { RgbController } from "./rgb-controller.js";

const FIRST_RETRY_MS = 15_000;
const MAX_RETRY_MS = 300_000;
const STABLE_MS = 60_000;

/**
 * Keeps the session open after the user authorized it once. It never starts a Windows service:
 * attempts happen only while the ASUS port is open, further apart after each one that does not last.
 */
export class AutoConnect {
	private attempts = 0;
	private authorized = false;
	private checking = false;
	private connectedSince: number | undefined;
	private nextAt = 0;

	public constructor(
		private readonly rgb: Pick<RgbController, "connect" | "snapshot">,
		private readonly isReachable: () => Promise<boolean>,
		private readonly save: (authorized: boolean) => Promise<void>,
	) {}

	public get enabled(): boolean {
		return this.authorized;
	}

	/**
	 * Applies the stored authorization.
	 * @param value Stored setting.
	 */
	public restore(value: unknown): void {
		this.authorized = value === true;
	}

	/**
	 * Records the user's decision, which survives restarts. Turning it off keeps the current session.
	 * @param enabled Whether to connect without asking.
	 */
	public async setEnabled(enabled: boolean): Promise<void> {
		this.attempts = 0;
		this.nextAt = 0;
		if (enabled !== this.authorized) {
			this.authorized = enabled;
			await this.save(enabled);
		}
	}

	/**
	 * Connects when authorized, disconnected and due. Call periodically.
	 */
	public async tick(): Promise<void> {
		const { state } = this.rgb.snapshot;
		if (state === "connected") {
			this.connectedSince ??= Date.now();
			// A session that drops right away must not restart the cycle at full speed.
			if (Date.now() - this.connectedSince >= STABLE_MS) {
				this.attempts = 0;
				this.nextAt = 0;
			}
			return;
		}
		this.connectedSince = undefined;
		if (!this.authorized || this.checking || state === "connecting" || Date.now() < this.nextAt) {
			return;
		}

		this.checking = true;
		try {
			if (!(await this.isReachable()) || !this.authorized) {
				return;
			}
			await this.rgb.connect();
			this.nextAt = Date.now() + Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** this.attempts++);
		} finally {
			this.checking = false;
		}
	}
}
