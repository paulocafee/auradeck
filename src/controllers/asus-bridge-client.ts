import { createConnection } from "node:net";

export const DEFAULT_PIPE_NAME = "auradeck.aura-bridge";

const MAX_RESPONSE_LENGTH = 64 * 1024;

export type EnumerationState = "blocked" | "sdkUnavailable" | "serviceUnavailable";

export type BridgeStatus = {
	readonly bridgeVersion: string;
	readonly com: "activated" | "notActivated";
	readonly controlAcquired: boolean;
	readonly deviceCount?: number;
	readonly enumeration: { readonly reason: string; readonly state: EnumerationState };
	readonly sdk: { readonly installed: boolean; readonly libraryPath?: string; readonly version?: string };
	readonly service: { readonly name: string; readonly state: string };
	readonly services?: readonly { readonly name: string; readonly state: string }[];
};

export type AuraDevice = {
	readonly capabilities: readonly string[];
	readonly id: string;
	readonly ledCount: number;
	readonly name?: string;
	readonly state: string;
	readonly type: string;
};

export type DiscoveryResult = {
	readonly devices: readonly AuraDevice[];
	readonly reason: string;
	readonly state: EnumerationState;
};

export type BridgeCapabilities = {
	readonly canControlLighting: boolean;
	readonly canEnumerate: boolean;
	readonly deviceTypes: readonly { readonly code: number; readonly type: string }[];
	readonly methods: readonly string[];
};

export type DiagnosticStep = {
	readonly hResult?: string;
	readonly message?: string;
	readonly status: "failed" | "notRun" | "ok";
};

export type DiagnosticDevice = {
	readonly errors: readonly string[];
	readonly height?: number;
	readonly id: string;
	readonly ledCount?: number;
	readonly name?: string;
	readonly type?: string;
	readonly typeCode?: string;
	readonly width?: number;
};

export type DiagnosticReport = {
	readonly devices: readonly DiagnosticDevice[];
	readonly deviceCount?: number;
	readonly durationMs?: number;
	readonly enumerate: DiagnosticStep;
	readonly errors: readonly string[];
	readonly outcome: string;
	readonly releaseControl: DiagnosticStep;
	readonly reportFile?: string;
	readonly startedAt?: string;
	readonly state: "completed" | "idle" | "interrupted" | "running" | "timedOut";
	readonly switchMode: DiagnosticStep;
};

export type DiagnosticTicket = {
	readonly expiresInSeconds: number;
	readonly token: string;
	readonly warning: string;
};

export type BridgeResults = {
	diagnosticEnumerate: DiagnosticReport;
	discoverDevices: DiscoveryResult;
	getCapabilities: BridgeCapabilities;
	getDiagnosticReport: DiagnosticReport;
	getStatus: BridgeStatus;
	prepareDiagnostic: DiagnosticTicket;
};

type BridgeResponse = {
	readonly error?: { readonly code: string; readonly message: string };
	readonly id?: string;
	readonly ok?: boolean;
	readonly result?: unknown;
};

/**
 * Sends one request to the local ASUS bridge over its named pipe.
 * @param method Protocol method.
 * @param pipeName Pipe name without the `\\.\pipe\` prefix.
 * @param timeoutMs Maximum time to wait for the whole exchange.
 * @param token Confirmation token, required only by `diagnosticEnumerate`.
 * @returns Result reported by the bridge.
 */
export function requestBridge<TMethod extends keyof BridgeResults>(
	method: TMethod,
	pipeName = DEFAULT_PIPE_NAME,
	timeoutMs = 3000,
	token?: string,
): Promise<BridgeResults[TMethod]> {
	return new Promise((resolve, reject) => {
		const socket = createConnection(`\\\\.\\pipe\\${pipeName}`);
		let received = "";

		const finish = (settle: () => void): void => {
			clearTimeout(timer);
			socket.destroy();
			settle();
		};
		const fail = (message: string): void => finish(() => reject(new Error(message)));
		const timer = setTimeout(() => fail(`ASUS bridge timed out on ${method}`), timeoutMs);

		socket.setEncoding("utf8");
		socket.on("connect", () => socket.write(`${JSON.stringify({ id: method, method, token })}\n`));
		socket.on("error", (error) => fail(`ASUS bridge unavailable: ${error.message}`));
		socket.on("close", () => fail("ASUS bridge closed the connection"));
		socket.on("data", (chunk: string) => {
			received += chunk;
			const end = received.indexOf("\n");

			if (end < 0) {
				if (received.length > MAX_RESPONSE_LENGTH) {
					fail("ASUS bridge response is too large");
				}

				return;
			}

			try {
				const response = JSON.parse(received.slice(0, end)) as BridgeResponse | null;

				if (response?.id !== method || response.ok !== true || typeof response.result !== "object") {
					fail(response?.error?.message ?? "Invalid ASUS bridge response");
					return;
				}

				finish(() => resolve(response.result as BridgeResults[TMethod]));
			} catch {
				fail("Invalid ASUS bridge response");
			}
		});
	});
}
