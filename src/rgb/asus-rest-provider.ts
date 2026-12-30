import { createConnection } from "node:net";

import { rgbToHex, type RgbColor } from "../utils/color.js";
import type { Acquisition, AsusCategory, RgbProvider } from "./rgb-provider.js";

export const ASUS_REST_URL = "http://127.0.0.1:27339/AuraSDK";

export const DIAGNOSTIC_CATEGORIES: readonly AsusCategory[] = ["Motherboard", "Motherboard_LED_Strip", "VGA", "Dram"];

const BASE_CATEGORIES: readonly AsusCategory[] = ["Motherboard", "VGA", "Dram"];

// Acquiring control took between 5 and 30 seconds on the reference machine.
const TIMEOUTS = { POST: 90_000, PUT: 10_000 };

// https://www.asus.com/microsite/aurareadygamesdk/appendix_c.html
const RESULT_NAMES: Readonly<Record<string, string>> = {
	"-1": "RESULT_INVALID",
	"1": "RESULT_NOT_READY",
	"2": "RESULT_INSTANCE_FAIL",
	"3": "RESULT_INVALID_PARAMETER",
	"4": "RESULT_EXCEPTION",
	"5": "RESULT_NOT_INIT",
	"6": "RESULT_NO_DEVICE",
	"10": "RESULT_INVALID_TYPE",
	"13": "RESULT_CATEGORY_REDEFINED",
	"15": "RESULT_NOT_SDK_CATEGORY",
};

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
 * The service answered with a documented result other than zero.
 */
export class AsusRestError extends Error {
	public constructor(
		public readonly resultCode: string,
		message: string,
		options?: ErrorOptions,
	) {
		super(message, options);
	}
}

/**
 * The request did not produce a valid ASUS result.
 */
export class AsusRequestError extends Error {
	public constructor(
		public readonly kind: "http" | "invalid" | "refused" | "timeout" | "transport",
		message: string,
		options?: ErrorOptions,
	) {
		super(message, options);
	}
}

/**
 * Real lighting control through the documented ASUS Aura Ready Game SDK REST API.
 * DELETE is deliberately absent: it crashed the GameSDK Service.
 */
export class AsusRestProvider implements RgbProvider {
	/**
	 * Adds the ARGB header category to the normal command. Off until the user validates it.
	 */
	public includeHeaders = false;
	public lastResponse = "nenhuma";
	public readonly simulated = false;

	public constructor(
		private readonly url = ASUS_REST_URL,
		private readonly timeouts = TIMEOUTS,
		private readonly log: (message: string) => void = () => {},
	) {}

	public get categories(): readonly AsusCategory[] {
		return this.includeHeaders ? [...BASE_CATEGORIES, "Motherboard_LED_Strip"] : BASE_CATEGORIES;
	}

	/**
	 * Code 13 is never taken as success. The service keeps its session when the plugin restarts, so
	 * the plugin asks it for a color: only a zero result proves that the open session is usable.
	 * @param color Color used by the verification.
	 * @returns How control was obtained.
	 */
	public async connect(color: RgbColor): Promise<Acquisition> {
		try {
			await this.send("POST", "", { category: "SDK" });
			return "new";
		} catch (error) {
			if (!(error instanceof AsusRestError) || error.resultCode !== "13") {
				throw error;
			}
			this.log("Código 13: o serviço já tem uma categoria aberta; verificando a sessão com um PUT");
			try {
				await this.setColor(color);
			} catch (verification) {
				if (!(verification instanceof AsusRestError)) {
					throw verification;
				}
				throw new AsusRestError("13", `${error.message} A sessão aberta não aceita cores (${verification.message}) Reinicie o GameSDK Service e conecte de novo.`, { cause: verification });
			}
			return "resumed";
		}
	}

	public async setCategoryColor(category: AsusCategory, color: RgbColor): Promise<void> {
		if (!DIAGNOSTIC_CATEGORIES.includes(category)) {
			throw new Error("Categoria ASUS inválida.");
		}
		await this.sendColors([category], color);
	}

	public async setColor(color: RgbColor): Promise<void> {
		await this.sendColors(this.categories, color);
	}

	private async exchange(method: keyof typeof TIMEOUTS, path: string, body: string): Promise<{ code: string; status: number }> {
		let response: Response;
		let raw: string;
		try {
			response = await fetch(`${this.url}${path}`, {
				method,
				body,
				headers: { "Content-Type": "application/json" },
				signal: AbortSignal.timeout(this.timeouts[method]),
			});
			raw = await response.text();
		} catch (error) {
			const { cause, message, name } = error as Error;
			if (name === "TimeoutError" || name === "AbortError") {
				throw new AsusRequestError("timeout", `O GameSDK Service não respondeu em ${this.timeouts[method] / 1000} s (${method}).`, { cause: error });
			}
			const code = typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code) : message;
			throw code === "ECONNREFUSED"
				? new AsusRequestError("refused", `O GameSDK Service não está aceitando conexões (${method}).`, { cause: error })
				: new AsusRequestError("transport", `A conexão com o GameSDK Service caiu (${method}: ${code}).`, { cause: error });
		}

		if (!response.ok) {
			throw new AsusRequestError("http", `O GameSDK Service retornou HTTP ${response.status} (${method}).`);
		}
		let result: unknown;
		try {
			const parsed: unknown = JSON.parse(raw);
			result = typeof parsed === "object" && parsed !== null && "result" in parsed ? parsed.result : undefined;
		} catch {
			result = undefined;
		}
		const code = String(result);
		if (!/^-?\d+$/.test(code)) {
			throw new AsusRequestError("invalid", `Resposta inválida do GameSDK Service (${method}).`);
		}
		return { code, status: response.status };
	}

	private async send(method: keyof typeof TIMEOUTS, path: string, payload: object): Promise<void> {
		const started = Date.now();
		const body = JSON.stringify(payload);
		const report = (outcome: string): void => {
			this.lastResponse = `${method}: ${outcome}`;
			this.log(`${method} ${this.url}${path} body=${body} -> ${outcome}, ${Date.now() - started} ms`);
		};
		if (method === "POST") {
			this.lastResponse = "POST: aguardando";
			this.log(`POST ${this.url}${path} body=${body}: iniciando`);
		}

		try {
			const { code, status } = await this.exchange(method, path, body);
			const name = RESULT_NAMES[code] ? ` ${RESULT_NAMES[code]}` : "";
			report(`HTTP ${status}, result ${code}${name}`);
			if (code !== "0") {
				throw new AsusRestError(code, `O GameSDK Service recusou ${method}: código ${code}${name}.`);
			}
		} catch (error) {
			if (error instanceof AsusRequestError) {
				report(`${error.kind}: ${error.message}`);
			}
			throw error;
		}
	}

	private async sendColors(categories: readonly AsusCategory[], color: RgbColor): Promise<void> {
		rgbToHex(color);
		// The API takes a decimal BGR value.
		const bgr = String((color.blue << 16) | (color.green << 8) | color.red);
		await this.send("PUT", "/AuraDevice", {
			data: categories.map((device) => ({ device, range: "all", color: bgr, apply: "true" })),
		});
	}
}
