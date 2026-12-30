import { createConnection } from "node:net";

const MAX_RESPONSE_LENGTH = 64 * 1024;

export type ServiceStatus = {
	readonly name: string;
	readonly pid?: number;
	readonly state: "notInstalled" | "running" | "stopped" | "unknown";
};

export type BridgeStatus = {
	readonly bridgeVersion: string;
	readonly services: readonly ServiceStatus[];
};

type BridgeResponse = {
	readonly error?: { readonly message: string };
	readonly id?: string;
	readonly ok?: boolean;
	readonly result?: Partial<BridgeStatus>;
};

/**
 * Asks the local bridge for the state of the ASUS services.
 * @param pipeName Pipe name without the `\\.\pipe\` prefix.
 * @param timeoutMs Maximum time to wait for the whole exchange.
 * @returns Status reported by the bridge.
 */
export function requestBridgeStatus(pipeName: string, timeoutMs = 2000): Promise<BridgeStatus> {
	return new Promise((resolve, reject) => {
		const socket = createConnection(`\\\\.\\pipe\\${pipeName}`);
		let received = "";

		const finish = (settle: () => void): void => {
			clearTimeout(timer);
			socket.destroy();
			settle();
		};
		const fail = (message: string): void => finish(() => reject(new Error(message)));
		const timer = setTimeout(() => fail("Bridge não respondeu a tempo"), timeoutMs);

		socket.setEncoding("utf8");
		socket.on("connect", () => socket.write('{"id":"status","method":"getStatus"}\n'));
		socket.on("error", (error) => fail(`Bridge indisponível: ${error.message}`));
		socket.on("close", () => fail("A Bridge encerrou a conexão"));
		socket.on("data", (chunk: string) => {
			received += chunk;
			const end = received.indexOf("\n");
			if (end < 0) {
				if (received.length > MAX_RESPONSE_LENGTH) {
					fail("Resposta da Bridge muito grande");
				}
				return;
			}

			let response: BridgeResponse | null;
			try {
				response = JSON.parse(received.slice(0, end)) as BridgeResponse | null;
			} catch {
				fail("Resposta inválida da Bridge");
				return;
			}
			const result = response?.result;
			if (response?.id !== "status" || response.ok !== true || !Array.isArray(result?.services)) {
				fail(response?.error?.message ?? "Resposta inválida da Bridge");
				return;
			}
			finish(() => resolve(result as BridgeStatus));
		});
	});
}
