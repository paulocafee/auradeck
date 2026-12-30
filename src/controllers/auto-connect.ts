import type { RgbController } from "./rgb-controller.js";

const FIRST_RETRY_MS = 15_000;
const MAX_RETRY_MS = 300_000;
const STABLE_MS = 60_000;

/**
 * Keeps the session open after the user applied a color once. It never starts a Windows service:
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

	/**
	 * Remembers that the user applied a color, so later runs connect on their own.
	 */
	public async authorize(): Promise<void> {
		if (!this.authorized) {
			this.authorized = true;
			await this.save(true);
		}
	}

	/**
	 * Applies the stored authorization.
	 * @param value Stored setting.
	 */
	public restore(value: unknown): void {
		this.authorized ||= value === true;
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
			if (!(await this.isReachable())) {
				return;
			}
			await this.rgb.connect();
			this.nextAt = Date.now() + Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** this.attempts++);
		} finally {
			this.checking = false;
		}
	}
}
