import { DEFAULT_PIPE_NAME, requestBridge, type DiagnosticReport } from "./asus-bridge-client.js";

export type DiagnosticCommand = {
	readonly command?: string;
	readonly token?: string;
};

export type DiagnosticMessage =
	| { readonly event: "error"; readonly message: string }
	| { readonly event: "report"; readonly report: DiagnosticReport }
	| { readonly event: "status"; readonly sdkVersion: string; readonly service: string }
	| { readonly event: "warning"; readonly token: string; readonly warning: string };

/**
 * Translates property inspector commands into bridge requests.
 */
export class DiagnosticController {
	public constructor(
		private readonly pipeName = DEFAULT_PIPE_NAME,
		private readonly pollDelayMs = 500,
		private readonly maxPolls = 240,
	) {}

	/**
	 * Handles one explicit user command. Only `run`, with the token shown beside the warning, starts a diagnostic.
	 * @param command Command sent by the property inspector.
	 * @param send Receives progress and results.
	 */
	public async handle(command: DiagnosticCommand, send: (message: DiagnosticMessage) => Promise<void>): Promise<void> {
		try {
			switch (command.command) {
				case "status": {
					const status = await requestBridge("getStatus", this.pipeName);
					await send({
						event: "status",
						sdkVersion: status.sdk.version ?? "não instalado",
						service: `${status.service.name}: ${status.service.state}`,
					});
					break;
				}
				case "prepare": {
					const { token, warning } = await requestBridge("prepareDiagnostic", this.pipeName);
					await send({ event: "warning", token, warning });
					break;
				}
				case "run":
					await this.run(command.token, send);
					break;
				case "report":
					await send({ event: "report", report: await this.readReport() });
					break;
			}
		} catch (error) {
			await send({ event: "error", message: error instanceof Error ? error.message : String(error) });
		}
	}

	/**
	 * Reads the last report without starting anything.
	 * @returns Last report known by the bridge.
	 */
	public readReport(): Promise<DiagnosticReport> {
		return requestBridge("getDiagnosticReport", this.pipeName);
	}

	private async run(token: string | undefined, send: (message: DiagnosticMessage) => Promise<void>): Promise<void> {
		let report = await requestBridge("diagnosticEnumerate", this.pipeName, 3000, token);
		await send({ event: "report", report });

		// A timed out run is still executing and may yet complete and release control.
		for (let poll = 0; (report.state === "running" || report.state === "timedOut") && poll < this.maxPolls; poll++) {
			await new Promise((resolve) => setTimeout(resolve, this.pollDelayMs));
			report = await this.readReport();
			await send({ event: "report", report });
		}
	}
}
