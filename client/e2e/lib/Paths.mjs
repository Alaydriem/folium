import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export class Paths {
    static IDENTIFIER = "com.alaydriem.folium.e2e";
    static PORT = Number(process.env.FOLIUM_E2E_PORT ?? 9341);
    static client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    static root = path.dirname(Paths.client);
    static release = path.join(Paths.root, "target", "release");
    // A name of its own, so the drive task does not take this app for the client that it runs.
    static exe = process.env.FOLIUM_E2E_EXE ?? path.join(Paths.release, "folium-e2e.exe");
    static work = path.resolve(
        process.env.FOLIUM_E2E_WORK ?? path.join(os.tmpdir(), "folium-e2e-work"),
    );
    static data = path.join(process.env.APPDATA ?? "", Paths.IDENTIFIER);
    static local = path.join(process.env.LOCALAPPDATA ?? "", Paths.IDENTIFIER);
}
