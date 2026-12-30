import { AsusRequestError, AsusRestError } from "../rgb/asus-rest-provider.js";
import type { AsusCategory, RgbProvider } from "../rgb/rgb-provider.js";
import { hsvToRgb, rgbToHex, rgbToHsv, type HsvColor, type RgbColor } from "../utils/color.js";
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
	readonly hex: string;
	readonly hsv: HsvColor;
	readonly lastAttempt: string | undefined;
	readonly lastError: string | undefined;
	readonly lastOperation: string;
	readonly resumed: boolean;
	readonly rgb: RgbColor;
	readonly sending: boolean;
	readonly simulated: boolean;
	readonly state: ConnectionState;
};

export type RgbControllerOptions = {
	readonly log?: (message: string) => void;
	readonly minIntervalMs?: number;
	/** Called each time the provider accepts the shared color. */
	readonly onAccepted?: (color: RgbColor) => void;
	/** Reads the GameSDK Service state; undefined when it cannot be determined. */
	readonly readService?: () => Promise<ServiceStatus | undefined>;
	readonly servicePollMs?: number;
};

const delay = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Owns the shared color and the provider session. Every provider call goes through one queue.
 */
export class RgbController {
	private connectAttempt: Promise<boolean> | undefined;
	private dirty = false;
	private forced = false;
	private hsv: HsvColor = rgbToHsv({ red: 124, green: 58, blue: 237 });
	private lastAttempt: string | undefined;
	private lastError: string | undefined;
	private lastOperation = "nenhuma";
	private readonly listeners: (() => void)[] = [];
	private readonly log: (message: string) => void;
	private readonly minIntervalMs: number;
	private readonly onAccepted: (color: RgbColor) => void;
	private queue: Promise<unknown> = Promise.resolve();
	private readonly readService: () => Promise<ServiceStatus | undefined>;
	private resumed = false;
	private sending = false;
	private sent: string | undefined;
	private servicePid: number | undefined;
	private readonly servicePollMs: number;
	private state: ConnectionState = "disconnected";
	private touched = false;
	private writing: Promise<boolean> | undefined;

	public constructor(
		private readonly provider: RgbProvider,
		{ log = (): void => {}, minIntervalMs = 100, onAccepted = (): void => {}, readService = async (): Promise<undefined> => undefined, servicePollMs = 500 }: RgbControllerOptions = {},
	) {
		this.log = log;
		this.minIntervalMs = minIntervalMs;
		this.onAccepted = onAccepted;
		this.readService = readService;
		this.servicePollMs = servicePollMs;
	}

	public get snapshot(): RgbSnapshot {
		const rgb = hsvToRgb(this.hsv);
		const hex = rgbToHex(rgb);
		return {
			accepted: this.state === "connected" && this.sent === hex,
			hex,
			hsv: this.hsv,
			lastAttempt: this.lastAttempt,
			lastError: this.lastError,
			lastOperation: this.lastOperation,
			resumed: this.resumed,
			rgb,
			sending: this.sending,
			simulated: this.provider.simulated,
			state: this.state,
		};
	}

	/**
	 * Turns one dial. Never rejects: a failed command is reported once, through the state.
	 * @param channel HSV channel.
	 * @param delta Degrees for hue, percentage points otherwise.
	 * @returns Whether the provider accepted the newest color.
	 */
	public adjust(channel: keyof HsvColor, delta: number): Promise<boolean> {
		const next = this.hsv[channel] + delta;
		return this.change({
			...this.hsv,
			[channel]: channel === "hue" ? ((next % 360) + 360) % 360 : Math.min(100, Math.max(0, next)),
		}, false);
	}

	/**
	 * Sends the current color again, even when it did not change.
	 * @returns Whether the provider accepted it.
	 */
	public apply(): Promise<boolean> {
		return this.change(this.hsv, true);
	}

	public applyRgb(color: RgbColor): Promise<boolean> {
		return this.change(rgbToHsv(color), true);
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
				? "O GameSDK Service foi reiniciado e a sessão foi perdida. Conecte de novo."
				: "O GameSDK Service parou. Inicie-o e conecte de novo.");
		} else if (state === "serviceUnavailable" && service.state === "running") {
			this.setState("disconnected");
		}
	}

	/**
	 * Acquires control and sends the current color. Only call on explicit user request.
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
	 * Sends one explicitly confirmed category test.
	 * @param category ASUS REST category.
	 * @param color Test color, independent of the shared one.
	 */
	public async diagnoseCategory(category: AsusCategory, color: RgbColor): Promise<void> {
		await this.exclusive(async () => {
			this.sending = true;
			this.record(`enviando teste ${category} ${rgbToHex(color)}`);
			await this.provider.setCategoryColor(category, color);
			// The devices may now differ from the shared color.
			this.sent = undefined;
			this.sending = false;
			this.record(`teste ${category} ${rgbToHex(color)} aceito; confirme visualmente`);
		});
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
			this.hsv = { hue: hue!, saturation: saturation!, value: brightness! };
			this.notify();
		}
	}

	public subscribe(listener: () => void): void {
		this.listeners.push(listener);
	}

	private async acquire(): Promise<boolean> {
		this.lastAttempt = new Date().toISOString();
		this.lastError = undefined;
		this.sent = undefined;
		this.resumed = false;
		this.setState("connecting");

		const service = await this.readService();
		if (service && service.state !== "running") {
			this.enter("serviceUnavailable", "O GameSDK Service está parado. Inicie-o e conecte de novo.");
			return false;
		}
		this.servicePid = service?.pid;
		try {
			this.resumed = (await this.provider.connect(hsvToRgb(this.hsv))) === "resumed";
		} catch (error) {
			await this.fail(error, true);
			return false;
		}
		this.record(this.resumed ? "sessão existente retomada" : "controle adquirido");
		this.setState("connected");
		return this.request(true);
	}

	private change(color: HsvColor, force: boolean): Promise<boolean> {
		hsvToRgb(color);
		this.hsv = { ...color };
		this.touched = true;
		return this.request(force);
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
					const color = hsvToRgb(this.hsv);
					const hex = rgbToHex(color);
					if (!forced && this.sent === hex) {
						return;
					}
					this.sending = true;
					this.notify();
					await this.provider.setColor(color);
					this.sent = hex;
					this.onAccepted(color);
					this.sending = false;
					this.record(`${hex} ${this.provider.simulated ? "simulado" : "aceito pela ASUS"}`);
				});
			}
		} catch {
			// Already reported by the queue.
		}
		this.dirty = false;
		this.writing = undefined;
		return this.snapshot.accepted;
	}

	private enter(state: ConnectionState, error: string): void {
		this.lastError = error;
		this.sent = undefined;
		this.servicePid = undefined;
		this.record(`falha: ${error}`);
		this.setState(state);
	}

	private exclusive(operation: () => Promise<void>): Promise<void> {
		const run = this.queue.then(async () => {
			if (this.state !== "connected") {
				throw new Error("Conecte o controle ASUS primeiro.");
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
			this.enter("serviceUnavailable", `${message} Inicie o serviço e conecte de novo.`);
			return;
		}
		const state = acquiring && kind === "timeout" ? "unknown" : "communicationError";
		this.enter(state, state === "unknown" ? `${message} Não se sabe se o controle foi adquirido; conecte de novo para verificar.` : message);

		// Windows takes a moment to report a crashed service as stopped.
		for (let poll = 0; kind !== "http" && kind !== "invalid" && poll < 4 && this.state === state; poll++) {
			const service = await this.readService();
			if (!service) {
				return;
			}
			if (this.state === state && (service.state !== "running" || (pid !== undefined && service.pid !== pid))) {
				this.enter("serviceUnavailable", `O GameSDK Service da ASUS parou durante o comando. ${service.state === "running" ? "Ele já voltou" : "Inicie o serviço"}; conecte de novo.`);
				return;
			}
			await delay(this.servicePollMs);
		}
	}

	private notify(): void {
		for (const listener of this.listeners) {
			listener();
		}
	}

	private record(operation: string): void {
		this.lastOperation = `${new Date().toLocaleTimeString("pt-BR")} ${operation}`;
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

	private sessionLost(service: ServiceStatus): boolean {
		return service.state !== "running" || (this.servicePid !== undefined && service.pid !== this.servicePid);
	}

	private setState(state: ConnectionState): void {
		if (state !== this.state) {
			this.log(`Conexão: ${this.state} -> ${state}`);
		}
		this.state = state;
		this.notify();
	}
}
