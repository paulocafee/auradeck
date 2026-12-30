import { randomUUID } from "node:crypto";

import { DIAGNOSTIC_CATEGORIES } from "../rgb/asus-rest-provider.js";
import type { AsusCategory } from "../rgb/rgb-provider.js";
import { hexToRgb, rgbToHex } from "../utils/color.js";
import type { RgbController } from "./rgb-controller.js";

type Pending = { category: AsusCategory; color: string; expiresAt: number; token: string };
export type CategoryResult = { category: AsusCategory; color: string; response: string; time: string };

/**
 * Two-step confirmation for one category; preparing never sends a hardware command.
 */
export class CategoryDiagnostic {
	public last: CategoryResult | undefined;
	private busy = false;
	private pending: Pending | undefined;

	public constructor(private readonly rgb: RgbController) {}

	/**
	 * Sends exactly one previously confirmed category command.
	 * @param token One-use confirmation token.
	 * @returns Result including failure details and time.
	 */
	public async confirm(token: unknown): Promise<CategoryResult> {
		const pending = this.pending;
		this.pending = undefined;
		if (this.busy || !pending || typeof token !== "string" || token !== pending.token || Date.now() > pending.expiresAt) {
			throw new Error("Confirmação inválida ou expirada; prepare novamente.");
		}
		this.busy = true;
		try {
			await this.rgb.diagnoseCategory(pending.category, hexToRgb(pending.color));
			this.last = { category: pending.category, color: pending.color, response: "result 0 — aceito; confirme visualmente", time: new Date().toISOString() };
		} catch (error) {
			this.last = { category: pending.category, color: pending.color, response: `Falha: ${error instanceof Error ? error.message : String(error)}`, time: new Date().toISOString() };
		} finally {
			this.busy = false;
		}
		return this.last;
	}

	/**
	 * Prepares a one-use confirmation tied to a category and color.
	 * @param category Untrusted category selected in the inspector.
	 * @param color Untrusted hex color.
	 * @returns Details to display before confirmation.
	 */
	public prepare(category: unknown, color: unknown): Pending {
		if (this.busy || this.rgb.snapshot.state !== "connected") {
			throw new Error("Conecte o controle ASUS e aguarde o diagnóstico atual.");
		}
		if (typeof color !== "string") {
			throw new Error("Cor inválida.");
		}
		const selected = DIAGNOSTIC_CATEGORIES.find((item) => item === category);
		if (!selected) {
			throw new Error("Categoria inválida.");
		}
		this.pending = { category: selected, color: rgbToHex(hexToRgb(color)), expiresAt: Date.now() + 30_000, token: randomUUID() };
		return this.pending;
	}
}
