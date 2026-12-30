import streamDeck, {
	action,
	type KeyDownEvent,
	type SendToPluginEvent,
	SingletonAction,
} from "@elgato/streamdeck";

import type { ProfileMonitor } from "../controllers/profile-monitor.js";
import type { AuraLab } from "../lab/aura-lab.js";

type JsonValue = Parameters<typeof streamDeck.ui.sendToPropertyInspector>[0];

const UUID = "com.auradeck.plugin.lab";

/**
 * Experimental comparison of providers. It only reads; nothing here controls lighting.
 */
@action({ UUID })
export class AuraLabAction extends SingletonAction {
	public constructor(
		private readonly lab: AuraLab,
		private readonly monitor: ProfileMonitor,
	) {
		super();
		monitor.onUpdate(() => {
			if (streamDeck.ui.action?.manifestId === UUID) {
				void streamDeck.ui.sendToPropertyInspector({ monitor: monitor.state } as unknown as JsonValue);
			}
		});
	}

	public override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		await ev.action.setTitle("LAB\nleitura");
	}

	public override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, Record<string, never>>): Promise<void> {
		if ((ev.payload as { command?: string } | null)?.command === "refresh") {
			this.monitor.start();
			const snapshot = { ...(await this.lab.snapshot()), monitor: this.monitor.state };
			await streamDeck.ui.sendToPropertyInspector(snapshot as unknown as JsonValue);
		}
	}
}
