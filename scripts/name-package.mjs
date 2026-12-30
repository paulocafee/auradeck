/* Copies the packed plugin to a versioned file name. */
import { copyFileSync, readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const target = `dist/AuraDeck-${version}.streamDeckPlugin`;

copyFileSync("dist/com.auradeck.plugin.streamDeckPlugin", target);
console.log(target);
