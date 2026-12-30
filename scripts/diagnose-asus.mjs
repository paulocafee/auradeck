// ASUS Aura enumeration diagnostic. Without --confirm-acquire-control it only reads status and the last report.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { requestBridge } from "../src/controllers/asus-bridge-client.ts";

const executable = fileURLToPath(
	new URL("../com.auradeck.plugin.sdPlugin/bin/aura-bridge/AuraDeck.AsusBridge.exe", import.meta.url),
);
const pipe = `auradeck.diagnostic.${process.pid}`;
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// The bridge is never killed here: it exits after this process does, once any acquired control is released.
spawn(executable, ["--pipe", pipe, "--parent-pid", String(process.pid)], { stdio: "ignore", windowsHide: true }).unref();

let status;
for (let attempt = 1; !status; attempt++) {
	await delay(500);
	status = await requestBridge("getStatus", pipe).catch((error) => {
		if (attempt === 10) {
			throw error;
		}
	});
}
console.log(JSON.stringify(status, null, 2));

if (!process.argv.includes("--confirm-acquire-control")) {
	const { warning } = await requestBridge("prepareDiagnostic", pipe);
	console.log(`\n${warning}\nNada foi executado. Para executar: npm run diagnose:asus -- --confirm-acquire-control`);
	console.log(JSON.stringify(await requestBridge("getDiagnosticReport", pipe), null, 2));
} else {
	const { token, warning } = await requestBridge("prepareDiagnostic", pipe);
	console.log(`\n${warning}\nExecutando uma vez...`);
	let report = await requestBridge("diagnosticEnumerate", pipe, 3000, token);

	for (let poll = 0; (report.state === "running" || report.state === "timedOut") && poll < 120; poll++) {
		await delay(500);
		report = await requestBridge("getDiagnosticReport", pipe);
	}
	console.log(JSON.stringify(report, null, 2));
}
