import { AsusRequestError, AsusRestError } from "../rgb/asus-rest-provider.js";
import type { RgbProvider } from "../rgb/rgb-provider.js";
import { hexToRgb, hsvToHex, hsvToRgb, rgbToHex, rgbToHsv, type HsvColor, type RgbColor } from "../utils/color.js";
import type { ServiceStatus } from "./asus-bridge-client.js";

/**
 * Session state. HTTP reachability and the Windows service are reported separately.
 */
export type ConnectionState =
	| "acquisitionError"
	| "communicationError"
	| "connected"
	| "connecting"
	| "disconnected"
	| "serviceUnavailable"
	| "unknown";

/**
 * Current state exposed to actions.
 */
export type RgbSnapshot = {
	/** The provider accepted exactly the current color. It does not prove a physical change. */
	readonly accepted: boolean;
	/** Color on the dials. It is only a preview while `pending`. */
	readonly hex: string;
	readonly hsv: HsvColor;
	readonly lastAttempt: string | undefined;
	readonly lastError: string | undefined;
	readonly lastOperation: string;
	/** The dials show a color that the user has not confirmed. */
	readonly pending: boolean;
	/** Windows is asking the user to approve the service restart, or running it. */
	readonly restarting: boolean;
	readonly resumed: boolean;
	readonly rgb: RgbColor;
	readonly sending: boolean;
	/** Last color accepted in this session. */
	readonly sentHex: string | undefined;
	readonly simulated: boolean;
	readonly state: ConnectionState;
	/** The service accepts colors but answers too fast to be reaching the devices. */
	readonly stuck: boolean;
	/** Last confirmed color: the one sent to the devices. */
	readonly target: HsvColor;
	readonly targetHex: string;
};

export type RgbControllerOptions = {
	readonly log?: (message: string) => void;
	readonly minIntervalMs?: number;
	/** Called each time the provider accepts the shared color. */
	readonly onAccepted?: (color: RgbColor) => void;
	/** Called when the normal command time of this computer is learned, or forgotten. */
	readonly onNormalTime?: (milliseconds: number | undefined) => void;
	/** Reads the GameSDK Service state; undefined when it cannot be determined. */
	readonly readService?: () => Promise<ServiceStatus | undefined>;
	/** Restarts the service with the user's approval. Called only by a press while the service is stuck or stopped. */
	readonly restartService?: () => Promise<boolean>;
	readonly servicePollMs?: number;
};

// After sleep or Windows Fast Startup the service can keep its old session and answer success without changing any light.
// Seen on real hardware: 78 ms or more per command when lights change, 4 ms or less when stuck. Computers that are
// normally faster than LEARN_MS are never judged, as both cases would look alike.
const LEARN_MS = 40;
const LEARN_COMMANDS = 5;
const STUCK_RATIO = 5;
const STUCK_COMMANDS = 3;

const delay = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Owns the shared color and the provider session. Turning a dial changes the shown color; confirming makes it the target. Every provider call goes through one queue.
 */
export class RgbController {
	/** Whether turning a dial applies the color without confirmation. */
	public live = false;
	private connectAttempt: Promise<boolean> | undefined;
	private dirty = false;
	private forced = false;
	/** A session opened by this run, with no command at normal speed yet. */
	private fresh = false;
	private lastAttempt: string | undefined;
	private lastCommandAt = 0;
	private lastError: string | undefined;
	private lastOperation = "none";
	private readonly listeners: (() => void)[] = [];
	private readonly log: (message: string) => void;
	private readonly minIntervalMs: number;
	private normalMs: number | undefined;
	private readonly onAccepted: (color: RgbColor) => void;
	private readonly onNormalTime: (milliseconds: number | undefined) => void;
	private queue: Promise<unknown> = Promise.resolve();
	private readonly readService: () => Promise<ServiceStatus | undefined>;
	private repeats = 0;
	private readonly restartService: (() => Promise<boolean>) | undefined;
	private restarting: Promise<boolean> | undefined;
	private resumed = false;
	private sending = false;
	private sent: string | undefined;
	private servicePid: number | undefined;
	private readonly servicePollMs: number;
	private shown: HsvColor = rgbToHsv({ red: 255, green: 0, blue: 0 });
	private slowCommands: number[] = [];
	private state: ConnectionState = "disconnected";
	private stuck = false;
	private target: HsvColor = this.shown;
	private touched = false;
	private writing: Promise<boolean> | undefined;

	public constructor(
		private readonly provider: RgbProvider,
		{ log = (): void => {}, minIntervalMs = 100, onAccepted = (): void => {}, onNormalTime = (): void => {}, readService = async (): Promise<undefined> => undefined, restartService, servicePollMs = 500 }: RgbControllerOptions = {},
	) {
		this.log = log;
		this.minIntervalMs = minIntervalMs;
		this.onAccepted = onAccepted;
		this.onNormalTime = onNormalTime;
		this.readService = readService;
		this.restartService = restartService;
		this.servicePollMs = servicePollMs;
	}

	public get snapshot(): RgbSnapshot {
		const rgb = hsvToRgb(this.shown);
		const hex = rgbToHex(rgb);
		const targetHex = hsvToHex(this.target);
		return {
			accepted: this.isAccepted() && hex === targetHex,
			hex,
			hsv: this.shown,
			lastAttempt: this.lastAttempt,
			lastError: this.lastError,
			lastOperation: this.lastOperation,
			pending: hex !== targetHex,
			restarting: this.restarting !== undefined,
			resumed: this.resumed,
			rgb,
			sending: this.sending,
			sentHex: this.isConnected() && !this.stuck ? this.sent : undefined,
			simulated: this.provider.simulated,
			state: this.state,
			stuck: this.isConnected() && this.stuck,
			target: this.target,
			targetHex,
		};
	}

	/**
	 * Turns one dial: only a preview, unless `live` is on. Never rejects: a failed command is reported once, through the state.
	 * @param channel HSV channel.
	 * @param delta Degrees for hue, percentage points otherwise.
	 * @returns Whether the provider accepted the newest color; false for a preview.
	 */
	public adjust(channel: keyof HsvColor, delta: number): Promise<boolean> {
		const next = this.shown[channel] + delta;
		this.shown = {
			...this.shown,
			[channel]: channel === "hue" ? ((next % 360) + 360) % 360 : Math.min(100, Math.max(0, next)),
		};
		this.touched = true;
		if (!this.live) {
			this.notify();
			return Promise.resolve(false);
		}
		this.target = this.shown;
		return this.request(false);
	}

	/**
	 * Confirms the shown color, connecting first when needed. With the service known to be stuck or stopped, asks to restart it.
	 * @returns Whether the provider accepted it.
	 */
	public apply(): Promise<boolean> {
		return this.confirm(this.shown);
	}

	public applyRgb(color: RgbColor): Promise<boolean> {
		return this.confirm(rgbToHsv(color));
	}

	/**
	 * Compares the session with the Windows service, so an idle session is not shown after a crash.
	 */
	public async checkService(): Promise<void> {
		const { state } = this;
		if (this.provider.simulated || (state !== "connected" && state !== "serviceUnavailable")) {
			return;
		}
		const service = await this.readService();
		if (!service || this.state !== state) {
			return;
		}
		if (state === "connected" && this.sessionLost(service)) {
			this.enter("serviceUnavailable", service.state === "running"
				? "The GameSDK Service restarted and the session was lost. Connect again."
				: "The GameSDK Service stopped. Start it and connect again.");
		} else if (state === "serviceUnavailable" && service.state === "running") {
			this.setState("disconnected");
		}
	}

	/**
	 * Acquires control and sends the confirmed color, never a preview.
	 * @returns Whether control was acquired and the color accepted.
	 */
	public connect(): Promise<boolean> {
		if (this.state === "connected") {
			return Promise.resolve(true);
		}
		this.connectAttempt ??= this.acquire().finally(() => (this.connectAttempt = undefined));
		return this.connectAttempt;
	}

	/**
	 * Repeats the last accepted color when the session has been idle. The ASUS service often crashed on the first
	 * command after minutes without any. This makes it rarer but does not prevent it: it also crashed on a repetition.
	 * @param idleMs Idle time that calls for a repetition.
	 */
	public async keepAlive(idleMs: number): Promise<void> {
		const isIdle = (): boolean => this.sent !== undefined && !this.dirty && Date.now() - this.lastCommandAt >= idleMs;
		if (this.provider.simulated || !this.isConnected() || !isIdle()) {
			return;
		}
		// A failure is already reported by the queue.
		await this.exclusive(async () => {
			if (!isIdle()) {
				return;
			}
			try {
				await this.transmit(hexToRgb(this.sent!), true);
			} catch (error) {
				this.log(`RGB: automatic color repeat failed after ${this.repeats} accepted repeats`);
				throw error;
			}
			this.repeats++;
			this.lastCommandAt = Date.now();
		}).catch(() => undefined);
	}

	/**
	 * Restores the color of the previous run unless the user already changed it.
	 * @param value Stored setting.
	 */
	public restore(value: unknown): void {
		if (this.touched || typeof value !== "object" || value === null) {
			return;
		}
		const { hue, saturation, value: brightness } = value as Partial<HsvColor>;
		if ([hue, saturation, brightness].every((item) => typeof item === "number" && Number.isFinite(item) && item >= 0)
			&& hue! < 360 && saturation! <= 100 && brightness! <= 100) {
			this.shown = { hue: hue!, saturation: saturation!, value: brightness! };
			this.target = this.shown;
			this.notify();
		}
	}

	/**
	 * Restores the normal command time learned in an earlier run.
	 * @param value Stored setting.
	 */
	public restoreNormalTime(value: unknown): void {
		if (typeof value === "number" && Number.isFinite(value) && value >= LEARN_MS) {
			this.normalMs ??= value;
		}
	}

	/**
	 * Sends a color without forcing a connection, for rotation while `live` is on.
	 * @param color New color.
	 * @returns Whether the provider accepted it.
	 */
	public show(color: RgbColor): Promise<boolean> {
		this.shown = rgbToHsv(color);
		this.target = this.shown;
		this.touched = true;
		return this.request(false);
	}

	public subscribe(listener: () => void): void {
		this.listeners.push(listener);
	}

	private async acquire(): Promise<boolean> {
		this.lastAttempt = new Date().toISOString();
		this.lastError = undefined;
		this.sent = undefined;
		this.resumed = false;
		this.stuck = false;
		this.setState("connecting");

		const service = await this.readService();
		if (service && service.state !== "running") {
			this.enter("serviceUnavailable", "The GameSDK Service is stopped. Start it and connect again.");
			return false;
		}
		this.servicePid = service?.pid;
		try {
			this.resumed = (await this.provider.connect(hsvToRgb(this.target))) === "resumed";
		} catch (error) {
			await this.fail(error, true);
			return false;
		}
		this.fresh = !this.resumed;
		this.record(this.resumed ? "existing session resumed" : "control acquired");
		this.setState("connected");
		return this.request(true);
	}

	private async confirm(color: HsvColor): Promise<boolean> {
		hsvToRgb(color);
		this.shown = { ...color };
		this.target = this.shown;
		this.touched = true;
		if (this.restarting) {
			this.notify();
			return this.restarting;
		}
		if (this.state === "connected") {
			// The user must have seen the warning before a press can restart anything.
			const warned = this.stuck;
			if (await this.request(true)) {
				return true;
			}
			// Still connected means a newer color replaced this one. Otherwise the session was already lost: open another, once.
			if (this.isConnected()) {
				return warned && this.stuck ? this.restart() : false;
			}
		} else if (this.state === "serviceUnavailable" && (await this.readService())?.state === "stopped") {
			return this.restart();
		}
		return this.connect();
	}

	private async drain(): Promise<boolean> {
		await Promise.resolve();
		try {
			while (this.dirty) {
				await this.exclusive(async () => {
					// Read here: changes made while waiting collapse into the newest color.
					const { forced } = this;
					this.dirty = false;
					this.forced = false;
					const color = hsvToRgb(this.target);
					const hex = rgbToHex(color);
					if (!forced && this.sent === hex) {
						return;
					}
					this.sending = true;
					this.notify();
					await this.transmit(color);
					this.sent = hex;
					this.repeats = 0;
					this.lastCommandAt = Date.now();
					if (!this.stuck) {
						this.onAccepted(color);
					}
					this.sending = false;
					this.record(`${hex} ${this.provider.simulated ? "simulated" : "accepted by ASUS"}${this.stuck ? ", but probably not applied" : ""}`);
				});
			}
		} catch {
			// Already reported by the queue.
		}
		this.dirty = false;
		this.writing = undefined;
		return this.isAccepted();
	}

	private enter(state: ConnectionState, error: string): void {
		this.lastError = error;
		this.sent = undefined;
		this.servicePid = undefined;
		this.record(`failed: ${error}`);
		this.setState(state);
	}

	private exclusive(operation: () => Promise<void>): Promise<void> {
		const run = this.queue.then(async () => {
			if (this.state !== "connected") {
				throw new Error("Connect to ASUS first.");
			}
			try {
				await operation();
			} catch (error) {
				// Leaves the connected state before the next queued command can run.
				this.sending = false;
				void this.fail(error, false);
				throw error;
			}
		});
		this.queue = run.then(() => delay(this.minIntervalMs), () => undefined);
		return run;
	}

	private async fail(error: unknown, acquiring: boolean): Promise<void> {
		const message = error instanceof Error ? error.message : String(error);
		const pid = this.servicePid;
		if (error instanceof AsusRestError) {
			this.enter(acquiring || error.resultCode === "5" ? "acquisitionError" : "communicationError", message);
			return;
		}
		const kind = error instanceof AsusRequestError ? error.kind : "invalid";
		if (kind === "refused") {
			this.enter("serviceUnavailable", `${message} Start the service and connect again.`);
			return;
		}
		const state = acquiring && kind === "timeout" ? "unknown" : "communicationError";
		this.enter(state, state === "unknown" ? `${message} It is unknown whether control was acquired; connect again to check.` : message);

		// Windows takes a moment to report a crashed service as stopped.
		for (let poll = 0; kind !== "http" && kind !== "invalid" && poll < 4 && this.state === state; poll++) {
			const service = await this.readService();
			if (!service) {
				return;
			}
			if (this.state === state && (service.state !== "running" || (pid !== undefined && service.pid !== pid))) {
				this.enter("serviceUnavailable", `The ASUS GameSDK Service stopped during the command. ${service.state === "running" ? "It is running again" : "Start the service"}; connect again.`);
				return;
			}
			await delay(this.servicePollMs);
		}
	}

	private isAccepted(): boolean {
		return this.isConnected() && !this.stuck && this.sent === hsvToHex(this.target);
	}

	private isConnected(): boolean {
		return this.state === "connected";
	}

	private isTooFast(milliseconds: number): boolean {
		return this.normalMs !== undefined && milliseconds < this.normalMs / STUCK_RATIO;
	}

	/**
	 * Learns the normal command time and judges whether commands still reach the devices.
	 * @param milliseconds Time the service took.
	 */
	private judge(milliseconds: number): void {
		const tooFast = this.isTooFast(milliseconds);
		if (tooFast && this.fresh) {
			// A session just opened cannot be an old one: this computer became faster.
			this.log("RGB: normal command time changed; learning it again");
			this.normalMs = undefined;
			this.onNormalTime(undefined);
			return;
		}
		if (tooFast !== this.stuck) {
			this.stuck = tooFast;
			this.lastError = tooFast ? "The GameSDK Service accepts colors but does not seem to change the lights. Restart it." : undefined;
			this.record(tooFast
				? `service stuck: ${STUCK_COMMANDS} commands took at most ${milliseconds} ms, ${this.normalMs} ms is normal; it needs a restart`
				: "service back to its normal command time");
		}
		if (tooFast) {
			return;
		}
		this.fresh = false;
		if (this.normalMs === undefined) {
			this.slowCommands = milliseconds >= LEARN_MS ? [...this.slowCommands, milliseconds] : [];
			if (this.slowCommands.length >= LEARN_COMMANDS) {
				this.normalMs = Math.min(...this.slowCommands);
				this.slowCommands = [];
				this.log(`RGB: normal command time is ${this.normalMs} ms`);
				this.onNormalTime(this.normalMs);
			}
		}
	}

	private notify(): void {
		for (const listener of this.listeners) {
			listener();
		}
	}

	private record(operation: string): void {
		this.lastOperation = `${new Date().toLocaleTimeString("en-GB")} ${operation}`;
		this.log(`RGB: ${operation}`);
		this.notify();
	}

	/**
	 * Without a session the color only changes locally; nothing stands in for the hardware.
	 * @param force Whether to resend an unchanged color.
	 * @returns Whether the newest color was accepted.
	 */
	private request(force: boolean): Promise<boolean> {
		if (this.state !== "connected") {
			this.notify();
			return Promise.resolve(false);
		}
		this.dirty = true;
		this.forced ||= force;
		this.writing ??= this.drain();
		this.notify();
		return this.writing;
	}

	/**
	 * Restarts the service and opens a new session with the confirmed color.
	 * @returns Whether the color was accepted afterwards.
	 */
	private restart(): Promise<boolean> {
		const { restartService } = this;
		if (!restartService) {
			return this.isConnected() ? Promise.resolve(false) : this.connect();
		}
		this.restarting ??= (async (): Promise<boolean> => {
			this.record("asking Windows to restart the GameSDK Service");
			const restarted = await restartService().catch(() => false);
			this.restarting = undefined;
			this.record(restarted ? "GameSDK Service restarted" : "GameSDK Service not restarted: refused or failed");
			if (!restarted) {
				return false;
			}
			if (this.isConnected() && this.stuck) {
				this.setState("disconnected");
			}
			return this.connect();
		})();
		this.notify();
		return this.restarting;
	}

	private sessionLost(service: ServiceStatus): boolean {
		return service.state !== "running" || (this.servicePid !== undefined && service.pid !== this.servicePid);
	}

	private setState(state: ConnectionState): void {
		if (state !== this.state) {
			this.log(`Connection: ${this.state} -> ${state}`);
		}
		this.state = state;
		this.notify();
	}

	/**
	 * Sends a color. A suspiciously fast answer is confirmed at once with the same color, so one odd measurement raises no alarm.
	 * @param color Color to send.
	 * @param quiet Whether to log only failures.
	 */
	private async transmit(color: RgbColor, quiet = false): Promise<void> {
		const time = async (): Promise<number> => {
			const started = performance.now();
			await (quiet ? this.provider.setColor(color, true) : this.provider.setColor(color));
			return Math.round(performance.now() - started);
		};
		let slowest = await time();
		for (let sent = 1; sent < STUCK_COMMANDS && !this.stuck && this.isTooFast(slowest); sent++) {
			slowest = Math.max(slowest, await time());
		}
		this.judge(slowest);
	}
}
