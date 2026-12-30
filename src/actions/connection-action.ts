import streamDeck, {
	action,
	type KeyDownEvent,
	type SendToPluginEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import { requestBridge } from "../controllers/asus-bridge-client.js";
import { CategoryDiagnostic } from "../controllers/category-diagnostic.js";
import type { RgbController } from "../controllers/rgb-controller.js";
import { ASUS_CATEGORIES, probeAsusRest, type AsusRestProvider } from "../rgb/asus-rest-provider.js";
import { STATE_LABELS } from "./color-dial-actions.js";

type JsonValue = Parameters<typeof streamDeck.ui.sendToPropertyInspector>[0];

const UUID = "com.auradeck.plugin.connection";
const CONFIRM_MS = 5000;

/**
 * Acquires real control after an explicit second press. Release is disabled.
 */
@action({ UUID })
export class ConnectionAction extends SingletonAction {
	private armedUntil = 0;
	private readonly categoryDiagnostic: CategoryDiagnostic;
	private statusTimer: ReturnType<typeof setTimeout> | undefined;

	public constructor(
		private readonly rgb: RgbController,
		private readonly provider: AsusRestProvider,
	) {
		super();
		this.categoryDiagnostic = new CategoryDiagnostic(rgb);
		rgb.subscribe(() => void this.repaint().catch((error: unknown) => streamDeck.logger.error(String(error))));
	}

	public override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		const { state } = this.rgb.snapshot;
		void streamDeck.logger.info(`Conexão ASUS: toque recebido; estado ${state}`);
		if (state === "connecting" || state === "real") {
			return;
		}

		if (Date.now() > this.armedUntil) {
			void streamDeck.logger.info("Conexão ASUS: aguardando segundo toque por 5 s");
			this.armedUntil = Date.now() + CONFIRM_MS;
			await ev.action.setTitle("Confirmar\nconectar?");
			setTimeout(() => void this.repaint().catch((error: unknown) => streamDeck.logger.error(String(error))), CONFIRM_MS);
			return;
		}

		this.armedUntil = 0;
		void streamDeck.logger.info("Conexão ASUS: segundo toque confirmado; iniciando aquisição REST");
		try {
			await this.rgb.connect();
			await ev.action.showOk();
		} catch (error) {
			streamDeck.logger.error(error instanceof Error ? error.message : String(error));
			await ev.action.showAlert();
		}
	}

	public override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, Record<string, never>>): Promise<void> {
		const payload = ev.payload as { command?: string; category?: unknown; color?: unknown; token?: unknown } | null;
		if (payload?.command === "refresh") {
			await this.sendStatus();
		} else if (payload?.command === "prepareCategory" || payload?.command === "confirmCategory") {
			try {
				if (payload.command === "prepareCategory") {
					const pending = this.categoryDiagnostic.prepare(payload.category, payload.color);
					await streamDeck.ui.sendToPropertyInspector({ event: "categoryPrepared", ...pending });
				} else {
					const result = await this.categoryDiagnostic.confirm(payload.token);
					void streamDeck.logger.info(`Diagnóstico REST: ${result.time} ${result.category} ${result.color}: ${result.response}`);
					await streamDeck.ui.sendToPropertyInspector({ event: "categoryResult", ...result });
				}
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				void streamDeck.logger.warn(`Diagnóstico REST: ${message}`);
				await streamDeck.ui.sendToPropertyInspector({ event: "categoryError", message });
			}
		}
	}

	public override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (ev.action.isKey()) {
			await ev.action.setTitle(this.title());
		}
	}

	private async repaint(): Promise<void> {
		if (Date.now() > this.armedUntil) {
			for (const visible of this.actions) {
				if (visible.isKey()) {
					await visible.setTitle(this.title());
				}
			}
		}

		if (streamDeck.ui.action?.manifestId === UUID) {
			clearTimeout(this.statusTimer);
			this.statusTimer = setTimeout(() => {
				void this.sendStatus().catch((error: unknown) => streamDeck.logger.error(String(error)));
			}, 500);
		}
	}

	private async sendStatus(): Promise<void> {
		const [bridgeResult, restResult] = await Promise.allSettled([requestBridge("getStatus"), probeAsusRest()]);
		const bridge = bridgeResult.status === "fulfilled" ? bridgeResult.value : undefined;
		if (!bridge && bridgeResult.status === "rejected") {
			void streamDeck.logger.warn(`Bridge indisponível: ${String(bridgeResult.reason)}`);
		}
		const status = {
			...this.rgb.snapshot,
			categories: ASUS_CATEGORIES,
			bridge: bridge ? "conectado" : "indisponível",
			lightingService: bridge?.service.state ?? "desconhecido",
			gameService: bridge?.services?.find((service) => service.name === "GameSDK Service")?.state ?? "desconhecido",
			rest: restResult.status === "fulfilled" && restResult.value ? "porta acessível (API não verificada)" : "indisponível",
			acquisitionMs: this.provider.acquisitionMs ?? (this.rgb.snapshot.state === "connecting" && this.provider.acquisitionStartedAt ? Date.now() - this.provider.acquisitionStartedAt : null),
			lastResponse: this.provider.lastResponse,
			categoryResult: this.categoryDiagnostic.last ?? null,
		};
		await streamDeck.ui.sendToPropertyInspector(status as unknown as JsonValue);
		if (status.state === "connecting" && streamDeck.ui.action?.manifestId === UUID) {
			clearTimeout(this.statusTimer);
			this.statusTimer = setTimeout(() => void this.sendStatus().catch((error: unknown) => streamDeck.logger.error(String(error))), 1000);
		}
	}

	private title(): string {
		const { accepted, sending, state } = this.rgb.snapshot;
		if (state === "real" && !accepted) {
			return sending ? "ASUS\nENVIANDO" : "ASUS\nADQUIRIDO";
		}
		return state === "simulation" ? "ASUS DESC.\nSIMULAÇÃO" : `ASUS\n${STATE_LABELS[state]}`;
	}
}
