/* Property inspector of the ASUS diagnostic action. */
const element = (id) => document.getElementById(id);
let socket;
let context;
let actionUuid;
let token;

function send(payload) {
	socket.send(JSON.stringify({ action: actionUuid, context, event: "sendToPlugin", payload }));
}

function closeConfirmation() {
	token = undefined;
	element("confirm").hidden = true;
	element("accept").checked = false;
	element("run").disabled = true;
}

function describe(report) {
	if (!report.startedAt) {
		return "Nenhum diagnóstico foi executado.";
	}

	const step = (value) => [value.status, value.hResult, value.message].filter(Boolean).join(" ");
	const devices = report.devices.map(
		(d) => `• ${d.name ?? "(sem nome)"} | ${d.type ?? "tipo ?"} ${d.typeCode ?? ""} | LEDs: ${d.ledCount ?? "?"}`
			+ (d.errors.length ? `\n  erros: ${d.errors.join("; ")}` : ""),
	);

	return [
		`Estado: ${report.state} (${report.outcome})`,
		`Início: ${report.startedAt}`,
		`SwitchMode: ${step(report.switchMode)}`,
		`Enumerate(0): ${step(report.enumerate)}`,
		`Dispositivos: ${report.deviceCount ?? "desconhecido"}`,
		...devices,
		`ReleaseControl(0): ${step(report.releaseControl)}`,
		...report.errors,
		report.reportFile ?? "",
	].join("\n");
}

function receive(message) {
	if (message.event === "status") {
		element("connection").textContent = "conectado";
		element("sdk").textContent = message.sdkVersion;
		element("service").textContent = message.service;
	} else if (message.event === "warning") {
		token = message.token;
		element("warning").textContent = message.warning;
		element("confirm").hidden = false;
	} else if (message.event === "report") {
		element("result").textContent = describe(message.report);
	} else if (message.event === "error") {
		element("result").textContent = `Erro: ${message.message}`;
		if (element("connection").textContent !== "conectado") {
			element("connection").textContent = "indisponível";
		}
	}
}

element("prepare").addEventListener("click", () => {
	closeConfirmation();
	send({ command: "prepare" });
});
element("report").addEventListener("click", () => send({ command: "report" }));
element("cancel").addEventListener("click", closeConfirmation);
element("accept").addEventListener("change", (event) => {
	element("run").disabled = !event.target.checked;
});
element("run").addEventListener("click", () => {
	send({ command: "run", token });
	closeConfirmation();
});

// Entry point called by the Stream Deck application.
window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	context = uuid;
	actionUuid = JSON.parse(actionInfo).action;
	socket = new WebSocket(`ws://127.0.0.1:${port}`);
	socket.addEventListener("open", () => {
		socket.send(JSON.stringify({ event: registerEvent, uuid }));
		send({ command: "status" });
	});
	socket.addEventListener("message", (event) => {
		const data = JSON.parse(event.data);
		if (data.event === "sendToPropertyInspector") {
			receive(data.payload);
		}
	});
};
