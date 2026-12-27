import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

// A root and a server certificate, made on this computer for the test server only. They stay in
// the work folder of the suite and never go into the repo.
export class Certificates {
    static DAYS = 30;
    static folder = path.join(Paths.work, "phone-certificates");

    static file(name) {
        return path.join(Certificates.folder, name);
    }

    // The app of an earlier build trusts the root of that time, so it is kept while it is young.
    static ensure() {
        const made = fs.statSync(Certificates.file("server.pem"), { throwIfNoEntry: false });
        const young = made && Date.now() - made.mtimeMs < (Certificates.DAYS - 5) * 86_400_000;
        if (young) return;
        fs.mkdirSync(Certificates.folder, { recursive: true });
        fs.writeFileSync(
            Certificates.file("openssl.cnf"),
            [
                "[req]",
                "distinguished_name = name",
                "prompt = no",
                "[name]",
                "CN = Folium test only",
                "[root]",
                "basicConstraints = critical, CA:TRUE",
                "keyUsage = critical, keyCertSign, cRLSign",
                "subjectKeyIdentifier = hash",
                "[server]",
                "basicConstraints = critical, CA:FALSE",
                "keyUsage = critical, digitalSignature",
                "extendedKeyUsage = serverAuth",
                "subjectAltName = IP:10.0.2.2, IP:127.0.0.1",
                "",
            ].join("\n"),
        );
        const key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
        const config = ["-config", "openssl.cnf"];
        const days = ["-days", String(Certificates.DAYS)];
        const root = ["-x509", "-extensions", "root", "-keyout", "root.key", "-out", "root.pem"];
        Certificates.openssl("req", ...key, ...config, ...days, ...root);
        const server = ["-new", "-keyout", "server.key", "-out", "server.csr"];
        Certificates.openssl("req", ...key, ...config, ...server);
        const signed = ["-CA", "root.pem", "-CAkey", "root.key", "-CAcreateserial"];
        const extensions = ["-extfile", "openssl.cnf", "-extensions", "server"];
        const files = ["-in", "server.csr", "-out", "server.pem"];
        Certificates.openssl("x509", "-req", ...signed, ...extensions, ...days, ...files);
    }

    // The root as the build of the app takes it: DER in base64, on one line.
    static root() {
        const pem = fs.readFileSync(Certificates.file("root.pem"), "utf8");
        return pem.replace(/-----[A-Z ]+-----|\s/g, "");
    }

    static openssl(...args) {
        const done = spawnSync("openssl", args, { cwd: Certificates.folder, encoding: "utf8" });
        if (done.status !== 0) {
            throw new Error(`openssl ${args[0]}: ${done.error?.message ?? done.stderr}`);
        }
    }
}
