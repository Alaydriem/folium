// Writes the made-up sample repo into an empty or new folder: node make.mjs <folder>
import { cpSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const target = process.argv[2];
if (!target || (existsSync(target) && readdirSync(target).length > 0)) {
    console.log("Give a folder that is new or empty.");
    process.exit(1);
}
cpSync(join(here, "notes"), target, { recursive: true });
if (existsSync(join(here, "artifacts"))) {
    cpSync(join(here, "artifacts"), join(target, "Artifacts"), { recursive: true });
}
