import streamDeck, {
	action,
	type KeyDownEvent,
	type SendToPluginEvent,
	SingletonAction,
} from "@elgato/streamdeck";

import type { DiagnosticCommand, DiagnosticController } from "../controllers/diagnostic-controller.js";

type JsonValue = Parameters<typeof streamDeck.ui.sendToPropertyInspector>[0];

/**
 * ASUS enumeration diagnostic. The key only shows the last report; running requires the property inspector.
 */
@action({ UUID: "com.auradeck.plugin.asus-diagnostic" })
export class AsusDiagnosticAction extends SingletonAction {
	public constructor(private readonly diagnostic: DiagnosticController) {
		super();
	}

	public override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		try {
			const report = await this.diagnostic.readReport();
			await ev.action.setTitle(
				report.deviceCount === undefined ? "ASUS\nsem dados" : `ASUS\n${report.deviceCount} disp.`,
			);
		} catch (error) {
			streamDeck.logger.warn(`Unable to read ASUS report: ${error instanceof Error ? error.message : String(error)}`);
			await ev.action.showAlert();
		}
	}

	public override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, Record<string, never>>): Promise<void> {
		await this.diagnostic.handle((ev.payload ?? {}) as DiagnosticCommand, async (message) => {
			streamDeck.logger.info(`ASUS diagnostic: ${JSON.stringify(message.event === "warning" ? message.event : message)}`);
			await streamDeck.ui.sendToPropertyInspector(message as unknown as JsonValue);
		});
	}
}
