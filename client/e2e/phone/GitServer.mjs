import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { Certificates } from "./Certificates.mjs";

// A git server over HTTPS for made-up notes. Only this computer and its emulators reach it.
export class GitServer {
    static TOKEN = "made-up-token";
    static NOTES = { "Beds.md": "# Beds\n\nBeans\n", "Seeds.md": "# Seeds\n\nPeas\n" };

    // `folder` is an empty folder of this run.
    constructor(folder) {
        this.folder = folder;
        this.refusing = false;
        // How long each answer waits, as on a slow server.
        this.delay = 0;
        this.entries = [];
        this.server = null;
    }

    get bare() {
        return path.join(this.folder, "garden.git");
    }

    // The address as an emulator sees it. The port stays the same after a stop.
    get url() {
        return `https://10.0.2.2:${this.port}/garden.git`;
    }

    async start() {
        Certificates.ensure();
        if (!fs.existsSync(this.bare)) this.seed();
        this.server = https.createServer(
            {
                key: fs.readFileSync(Certificates.file("server.key")),
                cert: fs.readFileSync(Certificates.file("server.pem")),
            },
            (request, response) => this.answer(request, response),
        );
        await new Promise((done, failed) => {
            this.server.once("error", failed);
            this.server.listen(this.port ?? 0, "127.0.0.1", done);
        });
        this.port = this.server.address().port;
    }

    async stop() {
        const server = this.server;
        this.server = null;
        if (!server) return;
        const closed = new Promise((done) => server.close(done));
        server.closeAllConnections();
        await closed;
    }

    // Answers 401 to every request while it is on.
    refuse(on) {
        this.refusing = on;
    }

    // One line for each request, such as "POST /garden.git/git-receive-pack 200".
    log() {
        return this.entries.map(
            ({ at, line, ended }) => `${at} ${line}${ended ? "" : " (the client hung up)"}`,
        );
    }

    // How many pushes went through.
    pushes() {
        return this.entries.filter(({ line }) => /POST \S+\/git-receive-pack 200$/.test(line))
            .length;
    }

    // The text of a note on the server, or null.
    texts(relative) {
        const args = ["--git-dir", this.bare, "show", `main:${relative}`];
        const done = spawnSync("git", args, { encoding: "utf8" });
        return done.status === 0 ? done.stdout : null;
    }

    commits() {
        const args = ["--git-dir", this.bare, "rev-list", "--count", "main"];
        return Number(spawnSync("git", args, { encoding: "utf8" }).stdout);
    }

    // A change from another device.
    write(relative, text) {
        const work = path.join(this.folder, "other");
        if (!fs.existsSync(work)) this.git(this.folder, "clone", "-q", this.bare, "other");
        this.git(work, "pull", "-q", "origin", "main");
        fs.mkdirSync(path.dirname(path.join(work, relative)), { recursive: true });
        fs.writeFileSync(path.join(work, relative), text);
        this.commit(work, "From another device");
        this.git(work, "push", "-q", "origin", "HEAD:main");
    }

    seed() {
        fs.mkdirSync(this.folder, { recursive: true });
        this.git(this.folder, "init", "-q", "--bare", "--initial-branch=main", "garden.git");
        const work = path.join(this.folder, "seed");
        this.git(this.folder, "init", "-q", "--initial-branch=main", "seed");
        for (const [name, text] of Object.entries(GitServer.NOTES)) {
            fs.writeFileSync(path.join(work, name), text);
        }
        this.commit(work, "First notes");
        this.git(work, "push", "-q", this.bare, "HEAD:main");
    }

    commit(work, message) {
        const author = ["-c", "user.name=Made Up", "-c", "user.email=made-up@example.invalid"];
        this.git(work, "add", "-A");
        this.git(work, ...author, "commit", "-q", "-m", message);
    }

    git(cwd, ...args) {
        const done = spawnSync("git", args, { cwd, encoding: "utf8" });
        if (done.status !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
    }

    async answer(request, response) {
        const address = new URL(request.url, "https://localhost");
        // Not "finish": a git client hangs up when it has the whole report of a push, and that can
        // be before the answer ends here.
        response.on("close", () => {
            const status = response.headersSent ? response.statusCode : "no answer";
            this.entries.push({
                at: new Date().toISOString(),
                line: `${request.method} ${address.pathname} ${status}`,
                ended: response.writableFinished,
            });
        });
        const [, coded = ""] = (request.headers.authorization ?? "").split(" ");
        const token = Buffer.from(coded, "base64").toString().split(":").pop();
        if (this.refusing || token !== GitServer.TOKEN) {
            request.resume();
            response.writeHead(401, { "WWW-Authenticate": 'Basic realm="made up"' });
            response.end();
            return;
        }
        if (this.delay) await new Promise((done) => setTimeout(done, this.delay));
        this.backend(request, response, address);
    }

    // `git http-backend` is a CGI program: the request is its input, and its output starts with
    // the headers.
    backend(request, response, address) {
        const { headers } = request;
        const child = spawn("git", ["http-backend"], {
            env: {
                ...process.env,
                GIT_PROJECT_ROOT: this.folder,
                GIT_HTTP_EXPORT_ALL: "1",
                PATH_INFO: address.pathname,
                QUERY_STRING: address.search.slice(1),
                REQUEST_METHOD: request.method,
                REMOTE_USER: "made-up",
                REMOTE_ADDR: "127.0.0.1",
                CONTENT_TYPE: headers["content-type"] ?? "",
                ...(headers["content-length"] && { CONTENT_LENGTH: headers["content-length"] }),
                ...(headers["content-encoding"] && {
                    HTTP_CONTENT_ENCODING: headers["content-encoding"],
                }),
                ...(headers["git-protocol"] && { GIT_PROTOCOL: headers["git-protocol"] }),
            },
            stdio: ["pipe", "pipe", "inherit"],
        });
        // The phone can hang up in the middle of a request.
        child.stdin.on("error", () => {});
        response.on("close", () => child.kill());
        request.pipe(child.stdin);

        let head = Buffer.alloc(0);
        let started = false;
        child.stdout.on("data", (part) => {
            if (started) {
                response.write(part);
                return;
            }
            head = Buffer.concat([head, part]);
            const end = head.indexOf("\r\n\r\n");
            if (end < 0) return;
            started = true;
            let status = 200;
            for (const line of head.subarray(0, end).toString().split("\r\n")) {
                const at = line.indexOf(":");
                const [name, value] = [line.slice(0, at), line.slice(at + 1).trim()];
                if (name.toLowerCase() === "status") status = Number.parseInt(value, 10);
                else response.setHeader(name, value);
            }
            response.writeHead(status);
            response.write(head.subarray(end + 4));
        });
        child.on("close", () => {
            if (!started) response.writeHead(500);
            response.end();
        });
    }
}
