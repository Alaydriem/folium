import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

export class ProbeFlow {
    name = "artifact probe";

    async run(s) {
        // The probe starts the app itself, and one client of an identifier runs at a time.
        await s.stop();
        const work = s.folder("probe");
        fs.mkdirSync(work, { recursive: true });
        const result = path.join(s.shots, "probe.txt");
        const done = spawnSync(
            process.execPath,
            [path.join(Paths.client, "e2e/probe/run.mjs"), Paths.exe, work, result],
            {
                cwd: Paths.client,
                encoding: "utf8",
                timeout: 300000,
                env: {
                    ...process.env,
                    FOLIUM_PROBE_IDENTIFIER: Paths.IDENTIFIER,
                    FOLIUM_PROBE_PORT: String(Paths.PORT),
                },
            },
        );
        fs.writeFileSync(path.join(work, "run.log"), `${done.stdout}\n${done.stderr}`);
        await s.start();
        const text = fs.existsSync(result) ? fs.readFileSync(result, "utf8") : done.stderr;
        const verdict = text.slice(text.indexOf("RESULT:")).split("\n").slice(0, 6).join(" ");
        s.check(done.status === 0, verdict || String(done.stderr).slice(-300));
    }
}
