import { hsvToRgb, rgbToHex, rgbToHsv, type HsvColor, type RgbColor } from "../utils/color.js";
import { AsusRequestError, AsusRestError } from "../rgb/asus-rest-provider.js";
import type { AsusCategory, RealRgbProvider, RgbProvider } from "../rgb/rgb-provider.js";

export type ProviderState = "connecting" | "error" | "real" | "simulation";

/**
 * Current RGB state exposed to actions.
 */
export type RgbSnapshot = {
	readonly hex: string;
	readonly hsv: HsvColor;
	readonly lastOperation: string;
	readonly message: string | undefined;
	readonly rgb: RgbColor;
	readonly simulated: boolean;
	readonly sending: boolean;
	readonly state: ProviderState;
	readonly accepted: boolean;
};

/**
 * Owns the single color shared by all actions and decides which provider receives it.
 */
export class RgbController {
	private accepted = false;
	private acquisitionUncertain = false;
	private connectAttempt: Promise<void> | undefined;
	private diagnostic: Promise<void> | undefined;
	private dirty = false;
	private hsv: HsvColor = rgbToHsv({ red: 124, green: 58, blue: 237 });
	private lastOperation = "nenhuma";
	private readonly listeners: (() => void)[] = [];
	private message: string | undefined;
	private sending = false;
	private state: ProviderState = "simulation";
	private writing: Promise<void> | undefined;

	public constructor(
		private readonly simulator: RgbProvider,
		private readonly real?: RealRgbProvider,
		private readonly minIntervalMs = 100,
	) {}

	public get snapshot(): RgbSnapshot {
		const rgb = hsvToRgb(this.hsv);

		return {
			accepted: this.accepted,
			hex: rgbToHex(rgb),
			hsv: this.hsv,
			lastOperation: this.lastOperation,
			message: this.message,
			rgb,
			sending: this.sending,
			simulated: this.state !== "real",
			state: this.state,
		};
	}

	/**
	 * Turns one dial: updates the shared color immediately and applies it.
	 * @param channel HSV channel.
	 * @param delta Degrees for hue, percentage points otherwise.
	 * @returns Snapshot after the newest color reached the provider.
	 */
	public async adjust(channel: keyof HsvColor, delta: number): Promise<RgbSnapshot> {
		const next = this.hsv[channel] + delta;
		return this.applyHsv({
			...this.hsv,
			[channel]: channel === "hue" ? ((next % 360) + 360) % 360 : Math.min(100, Math.max(0, next)),
		});
	}

	/**
	 * Applies the current color again.
	 * @returns Snapshot after the color reached the provider.
	 */
	public async apply(): Promise<RgbSnapshot> {
		return this.applyHsv(this.hsv);
	}

	/**
	 * Applies an HSV color to the active provider.
	 * @param color HSV value to apply.
	 * @returns Snapshot after the newest color reached the provider.
	 */
	public async applyHsv(color: HsvColor): Promise<RgbSnapshot> {
		hsvToRgb(color);
		this.hsv = { ...color };
		if (this.state === "real") {
			this.accepted = false;
		}
		await this.flush();
		return this.snapshot;
	}

	/**
	 * Applies an RGB color to the active provider.
	 * @param color RGB value to apply.
	 * @returns Snapshot after the newest color reached the provider.
	 */
	public async applyRgb(color: RgbColor): Promise<RgbSnapshot> {
		return this.applyHsv(rgbToHsv(color));
	}

	/**
	 * Acquires real control and applies the current color. Only call on explicit user request.
	 * @returns Completion of the acquisition and first color command.
	 */
	public async connect(): Promise<void> {
		if (this.connectAttempt) {
			return this.connectAttempt;
		}
		if (this.acquisitionUncertain) {
			throw new Error("Aquisição incerta. Reinicie o GameSDK Service e o Stream Deck manualmente antes de tentar novamente.");
		}
		if (!this.real || this.state === "real") {
			return;
		}
		this.connectAttempt = this.acquire();
		try {
			await this.connectAttempt;
		} finally {
			this.connectAttempt = undefined;
		}
	}

	/**
	 * Sends one explicitly confirmed category test after pending color writes complete.
	 * @param category ASUS REST category.
	 * @param color Test color, independent of the shared HSV state.
	 * @returns Completion of the individual command.
	 */
	public async diagnoseCategory(category: AsusCategory, color: RgbColor): Promise<void> {
		if (this.state !== "real" || !this.real) {
			throw new Error("Adquira o controle ASUS antes do diagnóstico.");
		}
		if (this.diagnostic) {
			throw new Error("Diagnóstico de categoria em andamento.");
		}
		this.diagnostic = this.runDiagnostic(category, color).finally(() => { this.diagnostic = undefined; });
		await this.diagnostic;
	}

	public async read(): Promise<RgbSnapshot> {
		return this.snapshot;
	}

	public subscribe(listener: () => void): void {
		this.listeners.push(listener);
	}

	private async acquire(): Promise<void> {
		if (!this.real) {
			throw new Error("Provider ASUS indisponível.");
		}
		this.accepted = false;
		this.setState("connecting", undefined);
		try {
			await this.real.connect();
		} catch (error) {
			if (error instanceof AsusRestError && error.resultCode === "13") {
				const failure = new Error(`${error.message} Categoria já definida; a sessão anterior é desconhecida. Reinicie o GameSDK Service manualmente e tente os dois toques novamente.`, { cause: error });
				this.fail(failure);
				throw failure;
			}
			if (error instanceof AsusRequestError && error.refusedBeforeConnect) {
				const failure = new Error(`${error.message} Verifique o GameSDK Service e tente novamente manualmente.`, { cause: error });
				this.fail(failure);
				throw failure;
			}
			this.acquisitionUncertain = true;
			const detail = error instanceof Error ? error.message : String(error);
			const failure = new Error(`${detail} Aquisição incerta: reinicie o GameSDK Service e o Stream Deck antes de tentar novamente.`, { cause: error });
			this.fail(failure);
			throw failure;
		}
		try {
			await this.writing;
			this.record("controle adquirido; aplicando cor");
			this.setState("real", undefined);
			await this.flush();
		} catch (error) {
			if (this.state !== "error") {
				this.fail(error);
			}
			throw error;
		}
	}

	private async drain(): Promise<void> {
		while (this.dirty) {
			this.dirty = false;
			const color = hsvToRgb(this.hsv);
			const provider = this.state === "real" && this.real ? this.real : this.simulator;

			try {
				if (!provider.simulated) {
					this.sending = true;
					this.record(`enviando ${rgbToHex(color)} à ASUS`);
					this.notify();
				}
				await provider.setColor(color);
			} catch (error) {
				this.sending = false;
				this.dirty = false;
				if (!provider.simulated) {
					this.acquisitionUncertain = true;
					const detail = error instanceof Error ? error.message : String(error);
					const failure = new Error(`${detail} Sessão incerta: reinicie o GameSDK Service e o Stream Deck antes de reconectar.`, { cause: error });
					this.fail(failure);
					throw failure;
				}
				this.fail(error);
				throw error;
			}

			if (!provider.simulated && !this.dirty) {
				this.accepted = true;
			}
			this.sending = false;
			this.record(`${rgbToHex(color)} ${provider.simulated ? "simulado" : "aceito pela ASUS"}`);
			this.notify();
			if (!provider.simulated) {
				await new Promise((resolve) => setTimeout(resolve, this.minIntervalMs));
			}
		}
	}

	private fail(error: unknown): void {
		this.accepted = false;
		const message = error instanceof Error ? error.message : String(error);
		this.record(`falha: ${message}`);
		this.setState("error", message);
	}

	/**
	 * Writes are serialized; colors requested while one is in flight collapse into the newest.
	 * @returns Settles once the newest color was written.
	 */
	private flush(): Promise<void> {
		if (this.diagnostic) {
			return this.diagnostic.then(() => this.flush());
		}
		this.dirty = true;
		this.writing ??= this.drain().finally(() => (this.writing = undefined));
		this.notify();
		return this.writing;
	}

	private notify(): void {
		for (const listener of this.listeners) {
			listener();
		}
	}

	private record(operation: string): void {
		this.lastOperation = `${new Date().toLocaleTimeString("pt-BR")} ${operation}`;
	}

	private async runDiagnostic(category: AsusCategory, color: RgbColor): Promise<void> {
		await this.writing;
		if (this.state !== "real" || !this.real) {
			throw new Error("Controle ASUS indisponível para o diagnóstico.");
		}
		try {
			this.sending = true;
			this.record(`enviando diagnóstico ${category} ${rgbToHex(color)}`);
			this.notify();
			await this.real.setCategoryColor(category, color);
			this.sending = false;
			this.accepted = false;
			this.record(`diagnóstico ${category} ${rgbToHex(color)} aceito pela API; verificação visual necessária`);
			this.message = "Diagnóstico individual enviado; a cor compartilhada pode diferir dos componentes.";
			this.notify();
			await new Promise((resolve) => setTimeout(resolve, this.minIntervalMs));
		} catch (error) {
			this.sending = false;
			this.acquisitionUncertain = true;
			const detail = error instanceof Error ? error.message : String(error);
			const failure = new Error(`${detail} Sessão incerta: reinicie o GameSDK Service e o Stream Deck antes de reconectar.`, { cause: error });
			this.fail(failure);
			throw failure;
		}
	}

	private setState(state: ProviderState, message: string | undefined): void {
		this.state = state;
		this.message = message;
		this.notify();
	}
}
