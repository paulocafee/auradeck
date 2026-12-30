import { rgbToHex, type RgbColor } from "../utils/color.js";
import type { AsusCategory, RealRgbProvider } from "./rgb-provider.js";
import { createConnection } from "node:net";

export const ASUS_REST_URL = "http://127.0.0.1:27339/AuraSDK";

/**
 * Checks only whether a TCP listener exists; does not initialize the SDK.
 * @param url Local REST endpoint.
 * @returns Whether the TCP port accepted a connection.
 */
export function probeAsusRest(url = ASUS_REST_URL): Promise<boolean> {
	const endpoint = new URL(url);
	return new Promise((resolve) => {
		const socket = createConnection({ host: endpoint.hostname, port: Number(endpoint.port) });
		const finish = (available: boolean): void => {
			socket.destroy();
			resolve(available);
		};
		socket.setTimeout(1500);
		socket.once("connect", () => finish(true));
		socket.once("error", () => finish(false));
		socket.once("timeout", () => finish(false));
	});
}

/**
 * The normal color command stays unchanged; the strip category is diagnostic-only.
 */
export const ASUS_CATEGORIES = [
	{ id: "Motherboard", label: "Placa-mãe", validation: "LEDs onboard validados pela API manual; fans não responderam no plugin" },
	{ id: "VGA", label: "Placa de vídeo", validation: "GPU validada visualmente no plugin 0.2.1" },
	{ id: "Dram", label: "Memória RAM", validation: "RAM validada visualmente no plugin 0.2.1" },
] as const;

export const DIAGNOSTIC_CATEGORIES: readonly AsusCategory[] = ["Motherboard", "Motherboard_LED_Strip", "VGA", "Dram"];

// Acquiring control took about 30 seconds on the reference machine.
const TIMEOUTS = { POST: 90_000, PUT: 10_000 };

export class AsusRestError extends Error {
	public readonly kind = "asus";
	public constructor(public readonly resultCode: string, message: string) {
		super(message);
	}
}

export class AsusRequestError extends Error {
	public constructor(
		public readonly kind: "http" | "invalid" | "timeout" | "transport",
		message: string,
		public readonly refusedBeforeConnect = false,
		options?: ErrorOptions,
	) {
		super(message, options);
	}
}

/**
 * Real lighting control through the documented ASUS Aura Ready Game SDK REST API.
 */
export class AsusRestProvider implements RealRgbProvider {
	public acquisitionId: string | undefined;
	public acquisitionMs: number | undefined;
	public acquisitionStartedAt: number | undefined;
	public lastResponse = "nenhuma";
	public readonly simulated = false;
	private attempts = 0;
	private color: RgbColor = { red: 0, green: 0, blue: 0 };

	public constructor(
		private readonly url = ASUS_REST_URL,
		private readonly timeouts = TIMEOUTS,
		private readonly log: (message: string) => void = () => {},
	) {}

	public async connect(): Promise<void> {
		const started = Date.now();
		this.acquisitionMs = undefined;
		this.acquisitionStartedAt = started;
		this.acquisitionId = `${process.pid}-${++this.attempts}`;
		try {
			await this.send("POST", "", { category: "SDK" }, this.acquisitionId);
		} finally {
			this.acquisitionMs = Date.now() - started;
		}
	}

	public async getColor(): Promise<RgbColor> {
		return { ...this.color };
	}

	public async setCategoryColor(category: AsusCategory, color: RgbColor): Promise<void> {
		if (!DIAGNOSTIC_CATEGORIES.includes(category)) {
			throw new Error("Categoria ASUS inválida.");
		}
		await this.sendColors([category], color);
	}

	public async setColor(color: RgbColor): Promise<RgbColor> {
		await this.sendColors(ASUS_CATEGORIES.map(({ id }) => id), color);
		this.color = { ...color };
		return { ...this.color };
	}

	private async send(method: keyof typeof TIMEOUTS, path: string, body?: object, attemptId?: string): Promise<void> {
		const started = Date.now();
		const requestBody = body ? JSON.stringify(body) : undefined;
		this.log(`${method} ${this.url}${path}: iniciando${attemptId ? ` tentativa=${attemptId} horário=${new Date(started).toISOString()} body=${requestBody}` : ""}`);
		this.lastResponse = `${method}: aguardando`;
		let response: Response;
		let raw: string;
		try {
			response = await fetch(`${this.url}${path}`, {
				method,
				body: requestBody ?? null,
				headers: { "Content-Type": "application/json" },
				signal: AbortSignal.timeout(this.timeouts[method]),
			});
			raw = await response.text();
		} catch (error) {
			const cause = error instanceof Error ? error.message : String(error);
			const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
			const causeError = error instanceof Error ? error.cause : undefined;
			const refused = !timeout && typeof causeError === "object" && causeError !== null && "code" in causeError && causeError.code === "ECONNREFUSED";
			const kind = timeout ? "timeout" : "transporte";
			this.lastResponse = `${method}: ${kind} (${cause})`;
			this.log(`${method}: ${kind} após ${Date.now() - started} ms${attemptId ? ` tentativa=${attemptId}` : ""}: ${cause}`);
			throw new AsusRequestError(timeout ? "timeout" : "transport", `GameSDK Service não respondeu (${method}, ${kind}: ${cause}).`, refused, { cause: error });
		}

		this.log(`${method}: HTTP ${response.status}, ${Date.now() - started} ms${attemptId ? ` tentativa=${attemptId} resposta=${JSON.stringify(raw)}` : ""}`);
		if (!response.ok) {
			this.lastResponse = `${method}: HTTP ${response.status}`;
			throw new AsusRequestError("http", `GameSDK Service retornou HTTP ${response.status} (${method}).`);
		}
		let result: unknown;
		try {
			const parsed: unknown = JSON.parse(raw);
			result = typeof parsed === "object" && parsed !== null && "result" in parsed ? parsed.result : undefined;
		} catch (error) {
			this.lastResponse = `${method}: resposta JSON inválida`;
			throw new AsusRequestError("invalid", `Resposta JSON inválida do GameSDK Service (${method}).`, false, { cause: error });
		}

		const code = typeof result === "number" || (typeof result === "string" && /^-?\d+$/.test(result)) ? String(result) : "inválido";
		if (code === "inválido") {
			this.lastResponse = `${method}: resultado inválido`;
			throw new AsusRequestError("invalid", `Resultado ASUS inválido (${method}).`);
		}
		this.lastResponse = `${method}: result ${code}`;
		this.log(`${method}: result ${code} (${code === "0" ? "aceito" : "recusado"}), ${Date.now() - started} ms${attemptId ? ` tentativa=${attemptId}` : ""}`);
		if (code !== "0") {
			const hint = code === "5" ? " (controle não adquirido; conecte novamente)" : code === "13" ? " (RESULT_CATEGORY_REDEFINED)" : "";
			throw new AsusRestError(code, `GameSDK Service recusou ${method}: código ${code}${hint}.`);
		}
	}

	private async sendColors(categories: readonly AsusCategory[], color: RgbColor): Promise<void> {
		rgbToHex(color);
		// The API takes a decimal BGR value.
		const bgr = String((color.blue << 16) | (color.green << 8) | color.red);
		try {
			await this.send("PUT", "/AuraDevice", {
				data: categories.map((device) => ({ device, range: "all", color: bgr, apply: "true" })),
			});
			this.log(`Categorias ${categories.join(", ")}: lote aceito; resultado individual desconhecido.`);
		} catch (error) {
			this.log(`Categorias ${categories.join(", ")}: lote falhou; resultado individual desconhecido.`);
			throw error;
		}
	}
}
