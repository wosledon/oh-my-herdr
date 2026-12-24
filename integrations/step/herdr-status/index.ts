// Reports Step Code's state to Herdr over OSC 7501 so it appears as an agent in
// the sidebar. Only writes inside a Herdr-managed terminal.

import type { ExtensionAPI } from "@step-harness/coding-agent";

const APP = "step-code";
const ENABLED = Boolean(process.env.HC_TERMINAL_ID || process.env.HC_TERMINAL_SOCKET);
let last = "";
let running = false;
let waiting = 0;

function b64(text: unknown): string | null {
	const clean = String(text ?? "")
		.replace(/[\u0000-\u001f\u007f]+/g, " ")
		.trim()
		.slice(0, 300);
	if (!clean) return null;
	return Buffer.from(clean, "utf8").toString("base64");
}

function emit(state: string, extra: { kind?: string; msg?: string } = {}): void {
	if (!ENABLED || !process.stdout?.isTTY) return;
	const parts = [`state=${state}`, `app=${APP}`];
	if (state === "blocked" && extra.kind) parts.push(`kind=${extra.kind}`);
	if (extra.msg) {
		const msg = b64(extra.msg);
		if (msg) parts.push(`msg=${msg}`);
	}
	const body = parts.join(":");
	if (body === last) return;
	last = body;
	process.stdout.write(`\x1b]7501;${body}\x07`);
}

export default function (pi: ExtensionAPI) {
	if (!ENABLED) return;

	pi.on("session_start", async () => {
		running = false;
		waiting = 0;
		emit("idle");
	});

	pi.on("agent_start", async () => {
		running = true;
		if (waiting === 0) emit("working");
	});

	pi.on("turn_start", async () => {
		running = true;
		if (waiting === 0) emit("working");
	});

	pi.on("agent_settled", async (event: any) => {
		running = false;
		if (waiting > 0) return;
		if (event?.failure) {
			emit("error", { msg: event.failure.message ?? event.failure.reason ?? "stopped" });
		} else {
			emit("done");
		}
	});

	pi.on("ui_prompt_start", async (event: any) => {
		waiting += 1;
		const kind = event?.kind === "confirm" ? "permission" : "question";
		emit("blocked", { kind, msg: event?.title ?? "Waiting for you" });
	});

	pi.on("ui_prompt_end", async () => {
		waiting = Math.max(0, waiting - 1);
		if (waiting === 0) emit(running ? "working" : "idle");
	});

	pi.on("session_shutdown", async () => {
		emit("clear");
	});
}
