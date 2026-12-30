import { readFile } from "node:fs/promises";
import { join } from "node:path";

import {
	DEFAULT_PIPE_NAME,
	requestBridge,
	type BridgeStatus,
	type DiagnosticReport,
} from "../controllers/asus-bridge-client.js";
import type { RgbController } from "../controllers/rgb-controller.js";

export const MODE_LABELS = {
	localExperiment: "Experimento local",
	readOnly: "Somente leitura",
	realControl: "API ASUS (sem validação física)",
	simulation: "Simulação",
} as const;

export type LabMode = keyof typeof MODE_LABELS;

export type LabDevice = {
	readonly capabilities: string;
	readonly color: string;
	readonly leds: number | undefined;
	readonly name: string;
	readonly type: string;
};

export type LabSection = {
	readonly devices: readonly LabDevice[];
	readonly discovery: string;
	readonly id: "auraSdk" | "globalControl" | "simulated" | "xmlProfile";
	readonly mode: LabMode;
	readonly notes: readonly string[];
	readonly origin: string;
	readonly title: string;
	readonly write: string;
};

export type XmlLabReport = {
	readonly activeProfile: {
		readonly devices: readonly {
			readonly colors: readonly string[];
			readonly ledCount: number;
			readonly name: string;
			readonly scene: string;
			readonly scope: string;
			readonly type: string;
		}[];
	};
	readonly experiments: readonly { readonly changes: number; readonly name: string; readonly valid: boolean }[];
	readonly generatedAt: string;
	readonly inventory: {
		readonly files: readonly { readonly kind: string; readonly path: string }[];
		readonly total: number;
	};
};

export type LabSnapshot = {
	readonly bridge: string;
	readonly bridgeControlAcquired: boolean | null;
	readonly restState: string;
	readonly sdkVersion: string;
	readonly sections: readonly (LabSection & { readonly modeLabel: string })[];
	readonly service: string;
};

export function defaultXmlReportPath(): string {
	return join(process.env.LOCALAPPDATA ?? "", "AuraDeck", "xml-lab", "lab-report.json");
}

/**
 * Prototype A: devices from the last stored SDK enumeration. Never starts a new one.
 * @param report Stored diagnostic report.
 * @returns Read-only view of the report.
 */
export function auraSdkSection(report: DiagnosticReport | undefined): LabSection {
	return {
		id: "auraSdk",
		title: "A · ASUS Aura SDK",
		mode: "readOnly",
		origin: report?.startedAt ? `Diagnóstico de ${report.startedAt}` : "Nenhum diagnóstico disponível",
		discovery: "IAuraSdk.Enumerate(0), após SwitchMode confirmado pelo usuário",
		write: "Documentada (IAuraRgbLight.Color + Apply); não implementada",
		devices: (report?.devices ?? []).map((device) => ({
			name: device.name ?? "(sem nome)",
			type: `${device.type ?? "?"} ${device.typeCode ?? ""}`.trim(),
			leds: device.ledCount,
			color: "não lida",
			capabilities: "IAuraSyncDevice; zonas não expostas",
		})),
		notes: ["Resultado armazenado, não é o estado atual do hardware."],
	};
}

/**
 * Prototype B: values saved in the active profile, read by AuraDeck.XmlProfileLab.
 * @param report Output of the XML lab.
 * @returns Devices and colors stored in the profile.
 */
export function xmlProfileSection(report: XmlLabReport | undefined): LabSection {
	const profiles = report?.inventory.files.filter((file) => file.kind === "activeProfile") ?? [];

	return {
		id: "xmlProfile",
		title: "B · Perfil XML",
		mode: "localExperiment",
		origin: report ? `Análise de ${report.generatedAt}` : "Execute npm run lab:xml",
		discovery: "Leitura de LastProfile.xml (cena Group/S0)",
		write: "Somente cópias na pasta do AuraDeck; nada é aplicado",
		devices: (report?.activeProfile.devices ?? [])
			.filter((device) => device.scope === "Group" && device.scene === "S0")
			.map((device) => ({
				name: device.name,
				type: device.type,
				leds: device.ledCount,
				color: `salva no perfil (pode não ser a exibida): ${device.colors.join(", ")}`,
				capabilities: "cor e HSL por LED",
			})),
		notes: report
			? [
					`${report.inventory.total} XML inventariados.`,
					...profiles.map((file) => `Perfil: ${file.path}`),
					...report.experiments.map(
						(e) => `${e.name}: ${e.changes} alterações na cópia, ${e.valid ? "estrutura válida" : "inválida"}`,
					),
					"Não há prova de que o LightingService aceite um XML editado.",
			]
			: ["Sem análise de perfis."],
	};
}

/**
 * Prototype C: research outcome only, there is no code path for it.
 * @returns Static findings.
 */
export function globalControlSection(): LabSection {
	return {
		id: "globalControl",
		title: "C · Controle global",
		mode: "readOnly",
		origin: "Documentação pública ASUS",
		discovery: "Pesquisa; nenhuma chamada realizada",
		write: "Não implementada",
		devices: [],
		notes: [
			"Nenhuma API pública para alterar a cor do grupo do Armoury Crate foi encontrada.",
			"Aura Ready Game SDK (REST) documenta cor por categoria, mas exige aquisição de controle.",
		],
	};
}

export async function simulatedSection(rgb: RgbController): Promise<LabSection> {
	const { accepted, hex, simulated } = await rgb.read();

	return {
		id: "simulated",
		title: "Provider ativo",
		mode: simulated ? "simulation" : "realControl",
		origin: simulated ? "Memória do plugin" : "API REST ASUS",
		discovery: "Não descobre hardware",
		write: simulated ? "Simulada" : "Por categoria, após conexão confirmada",
		devices: [],
		notes: [`Cor ${simulated ? "simulada" : accepted ? "aceita pela API, sem confirmação física" : "pendente"}: ${hex}`],
	};
}

/**
 * Builds the read-only comparison shown by the lab. Only asks the bridge for status and the stored report.
 */
export class AuraLab {
	public constructor(
		private readonly rgb: RgbController,
		private readonly pipeName = DEFAULT_PIPE_NAME,
		private readonly xmlReportPath = defaultXmlReportPath(),
	) {}

	public async snapshot(): Promise<LabSnapshot> {
		const [status, report, xml] = await Promise.all([
			requestBridge("getStatus", this.pipeName).catch((): BridgeStatus | undefined => undefined),
			requestBridge("getDiagnosticReport", this.pipeName).catch((): DiagnosticReport | undefined => undefined),
			readFile(this.xmlReportPath, "utf8")
				.then((text) => JSON.parse(text) as XmlLabReport)
				.catch(() => undefined),
		]);
		const sections = [
			auraSdkSection(report),
			xmlProfileSection(xml),
			globalControlSection(),
			await simulatedSection(this.rgb),
		];

		return {
			bridge: status ? "conectado" : "indisponível",
			bridgeControlAcquired: status?.controlAcquired ?? null,
			restState: this.rgb.snapshot.state,
			sdkVersion: status?.sdk.version ?? "desconhecida",
			service: status ? `${status.service.name}: ${status.service.state}` : "desconhecido",
			sections: sections.map((section) => ({ ...section, modeLabel: MODE_LABELS[section.mode] })),
		};
	}
}
