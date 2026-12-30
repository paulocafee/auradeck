import streamDeck, {
	action,
	type KeyDownEvent,
	type SendToPluginEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import type { BridgeMonitor } from "../controllers/bridge-monitor.js";
import { CategoryDiagnostic } from "../controllers/category-diagnostic.js";
import type { ConnectionState, RgbController } from "../controllers/rgb-controller.js";
import type { SettingsStore } from "../controllers/settings-store.js";
import { probeAsusRest, type AsusRestProvider } from "../rgb/asus-rest-provider.js";
import { describeState } from "./color-dial-actions.js";

type JsonValue = Parameters<typeof streamDeck.ui.sendToPropertyInspector>[0];
type Command = { category?: unknown; color?: unknown; command?: string; enabled?: unknown; token?: unknown };

const UUID = "com.auradeck.plugin.connection";
const CONFIRM_MS = 5000;
const FAILURES: readonly ConnectionState[] = ["acquisitionError", "communicationError", "serviceUnavailable", "unknown"];

const logError = (error: unknown): void => void streamDeck.logger.error(String(error));

/**
 * Acquires real control after an explicit second press. Release is not offered: it crashed the service.
 */
@action({ UUID })
export class ConnectionAction extends SingletonAction {
	private armedUntil = 0;
	private readonly categoryDiagnostic: CategoryDiagnostic;
	private lastState: ConnectionState;
	private statusTimer: ReturnType<typeof setTimeout> | undefined;

	public constructor(
		private readonly rgb: RgbController,
		private readonly provider: AsusRestProvider,
		private readonly bridge: Pick<BridgeMonitor, "status">,
		private readonly settings: Pick<SettingsStore, "update">,
	) {
		super();
		this.categoryDiagnostic = new CategoryDiagnostic(rgb);
		this.lastState = rgb.snapshot.state;
		rgb.subscribe(() => void this.onChange().catch(logError));
	}

	public override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		const { state } = this.rgb.snapshot;
		if (state === "connecting") {
			return;
		}
		if (state === "connected") {
			await ev.action.showOk();
			return;
		}

		if (Date.now() > this.armedUntil) {
			this.armedUntil = Date.now() + CONFIRM_MS;
			await ev.action.setTitle("Confirmar\nconectar?");
			setTimeout(() => void this.repaint().catch(logError), CONFIRM_MS + 1);
			return;
		}

		this.armedUntil = 0;
		// Failures alert once, through the state change.
		if (await this.rgb.connect()) {
			await ev.action.showOk();
		}
	}

	public override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, Record<string, never>>): Promise<void> {
		const payload = ev.payload as Command | null;
		switch (payload?.command) {
			case "refresh":
				await this.sendStatus();
				break;
			case "includeHeaders":
				await this.settings.update({ includeHeaders: payload.enabled === true });
				this.provider.includeHeaders = payload.enabled === true;
				if (this.rgb.snapshot.state === "connected") {
					await this.rgb.apply();
				}
				await this.sendStatus();
				break;
			case "prepareCategory":
			case "confirmCategory":
				await this.runCategoryTest(payload);
				break;
		}
	}

	public override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (ev.action.isKey()) {
			await ev.action.setTitle(this.title());
		}
	}

	private async onChange(): Promise<void> {
		const { state } = this.rgb.snapshot;
		const failed = state !== this.lastState && FAILURES.includes(state);
		this.lastState = state;
		if (failed) {
			for (const visible of this.actions) {
				if (visible.isKey()) await visible.showAlert();
			}
		}
		await this.repaint();
		if (streamDeck.ui.action?.manifestId === UUID) {
			clearTimeout(this.statusTimer);
			this.statusTimer = setTimeout(() => void this.sendStatus().catch(logError), 300);
		}
	}

	private async repaint(): Promise<void> {
		if (Date.now() <= this.armedUntil) {
			return;
		}
		for (const visible of this.actions) {
			if (visible.isKey()) await visible.setTitle(this.title());
		}
	}

	private async runCategoryTest(payload: Command): Promise<void> {
		try {
			if (payload.command === "prepareCategory") {
				const pending = this.categoryDiagnostic.prepare(payload.category, payload.color);
				await streamDeck.ui.sendToPropertyInspector({ event: "categoryPrepared", ...pending });
			} else {
				const result = await this.categoryDiagnostic.confirm(payload.token);
				streamDeck.logger.info(`Teste de categoria: ${result.category} ${result.color}: ${result.response}`);
				await streamDeck.ui.sendToPropertyInspector({ event: "categoryResult", ...result });
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			await streamDeck.ui.sendToPropertyInspector({ event: "categoryError", message });
		}
	}

	private async sendStatus(): Promise<void> {
		const [bridge, port] = await Promise.all([this.bridge.status().catch(() => undefined), probeAsusRest()]);
		const service = (name: string): string => bridge?.services.find((item) => item.name === name)?.state ?? "unknown";
		await streamDeck.ui.sendToPropertyInspector({
			...this.rgb.snapshot,
			bridge: bridge !== undefined,
			checkedAt: new Date().toISOString(),
			event: "status",
			gameService: service("GameSDK Service"),
			includeHeaders: this.provider.includeHeaders,
			lastResponse: this.provider.lastResponse,
			lightingService: service("LightingService"),
			port,
		} as unknown as JsonValue);
	}

	private title(): string {
		return `ASUS\n${describeState(this.rgb.snapshot)}`;
	}
}
