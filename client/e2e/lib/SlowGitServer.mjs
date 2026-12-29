import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

// A git server for made-up notes that only this computer reaches. It can send slowly, or refuse.
export class SlowGitServer {
    static NOTES = 300;
    // Files that git cannot make smaller, so that the clone has something to send.
    static PICTURES = 40;
    static TICK = 50;

    // `folder` is an empty folder of this run.
    constructor(folder) {
        this.folder = folder;
        // Bytes in one second. 0 sends as fast as it can.
        this.rate = 0;
        // Bytes in one second that it takes of a request. 0 takes them as fast as they come.
        this.taking = 0;
        this.refusing = false;
    }

    get url() {
        return `http://127.0.0.1:${this.server.address().port}/orchard.git`;
    }

    async start() {
        this.seed();
        this.server = http.createServer((request, response) => {
            if (this.refusing) {
                request.resume();
                response.writeHead(401, { "WWW-Authenticate": 'Basic realm="made up"' });
                response.end();
            } else this.backend(request, response);
        });
        await new Promise((done) => this.server.listen(0, "127.0.0.1", done));
    }

    async stop() {
        const closed = new Promise((done) => this.server.close(done));
        this.server.closeAllConnections();
        await closed;
    }

    seed() {
        const work = path.join(this.folder, "seed");
        fs.mkdirSync(path.join(work, "Trees"), { recursive: true });
        for (let at = 0; at < SlowGitServer.NOTES; at++) {
            fs.writeFileSync(path.join(work, "Trees", `Tree ${at}.md`), `# Tree ${at}\n`);
        }
        for (let at = 0; at < SlowGitServer.PICTURES; at++) {
            fs.writeFileSync(path.join(work, `Leaf ${at}.bin`), crypto.randomBytes(50_000));
        }
        const author = ["-c", "user.name=Made Up", "-c", "user.email=made-up@example.invalid"];
        this.git(this.folder, "init", "-q", "--bare", "--initial-branch=main", "orchard.git");
        this.git(path.join(this.folder, "orchard.git"), "config", "http.receivepack", "true");
        this.git(work, "init", "-q", "--initial-branch=main");
        this.git(work, "add", "-A");
        this.git(work, ...author, "commit", "-q", "-m", "First trees");
        this.git(work, "push", "-q", path.join(this.folder, "orchard.git"), "HEAD:main");
    }

    // What the server holds under this name, or null.
    text(relative) {
        const bare = path.join(this.folder, "orchard.git");
        const args = ["--git-dir", bare, "show", `main:${relative}`];
        const done = spawnSync("git", args, { encoding: "utf8" });
        return done.status === 0 ? done.stdout : null;
    }

    git(cwd, ...args) {
        const done = spawnSync("git", args, { cwd, encoding: "utf8" });
        if (done.status !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
    }

    // `git http-backend` is a CGI program: its output starts with the headers.
    backend(request, response) {
        const { headers } = request;
        const address = new URL(request.url, "http://localhost");
        const child = spawn("git", ["http-backend"], {
            env: {
                ...process.env,
                GIT_PROJECT_ROOT: this.folder,
                GIT_HTTP_EXPORT_ALL: "1",
                PATH_INFO: address.pathname,
                QUERY_STRING: address.search.slice(1),
                REQUEST_METHOD: request.method,
                CONTENT_TYPE: headers["content-type"] ?? "",
                ...(headers["content-encoding"] && {
                    HTTP_CONTENT_ENCODING: headers["content-encoding"],
                }),
                ...(headers["git-protocol"] && { GIT_PROTOCOL: headers["git-protocol"] }),
            },
            stdio: ["pipe", "pipe", "inherit"],
        });
        // The app hangs up when the person cancels.
        child.stdin.on("error", () => {});
        if (this.taking) void this.feed(request, child.stdin);
        else request.pipe(child.stdin);
        const parts = [];
        child.stdout.on("data", (part) => parts.push(part));
        child.on("close", () => void this.send(response, Buffer.concat(parts)));
        response.on("close", () => child.kill());
    }

    // While it waits, nothing more is read, so the sender has to wait too.
    async feed(request, into) {
        try {
            for await (const part of request) {
                let at = 0;
                while (at < part.length) {
                    const size = this.taking
                        ? (this.taking * SlowGitServer.TICK) / 1000
                        : part.length;
                    into.write(part.subarray(at, at + size));
                    at += size;
                    if (this.taking) await new Promise((d) => setTimeout(d, SlowGitServer.TICK));
                }
            }
            into.end();
        } catch {
            // The app hung up in the middle.
            into.destroy();
        }
    }

    async send(response, all) {
        const end = all.indexOf("\r\n\r\n");
        let status = end < 0 ? 500 : 200;
        for (const line of all.subarray(0, Math.max(end, 0)).toString().split("\r\n")) {
            const at = line.indexOf(":");
            if (at < 0) continue;
            const [name, value] = [line.slice(0, at), line.slice(at + 1).trim()];
            if (name.toLowerCase() === "status") status = Number.parseInt(value, 10);
            else response.setHeader(name, value);
        }
        response.writeHead(status);
        let at = end < 0 ? all.length : end + 4;
        while (at < all.length && !response.destroyed) {
            const size = this.rate ? (this.rate * SlowGitServer.TICK) / 1000 : all.length;
            response.write(all.subarray(at, at + size));
            at += size;
            if (this.rate) await new Promise((done) => setTimeout(done, SlowGitServer.TICK));
        }
        response.end();
    }
}
