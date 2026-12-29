import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { Paths } from "./Paths.mjs";

// The sync server program as one process of this run, and a member of it that is not Folium.
export class RelayServer {
    static EXE = path.join(Paths.root, "target", "debug", "folium-server.exe");

    // The server holds a second ring of a channel until this long after the first one.
    static GAP = 61_000;

    // `data` is an empty folder of this run. `host` is where it listens.
    constructor(data, host = "127.0.0.1") {
        this.data = data;
        this.host = host;
        this.port = 0;
        this.child = null;
        this.said = [];
    }

    get url() {
        return `http://127.0.0.1:${this.port}`;
    }

    env() {
        return {
            ...process.env,
            FOLIUM_SERVER_DATA: this.data,
            FOLIUM_SERVER_LISTEN: `${this.host}:${this.port}`,
        };
    }

    async start() {
        if (!fs.existsSync(RelayServer.EXE)) {
            spawnSync("mise", ["run", "build-server"], { shell: true, stdio: "inherit" });
        }
        const free = net.createServer();
        await new Promise((done) => free.listen(0, this.host, done));
        this.port = free.address().port;
        await new Promise((done) => free.close(done));
        this.child = spawn(RelayServer.EXE, [], { env: this.env() });
        this.child.stdout.on("data", (part) => this.said.push(String(part)));
        this.child.stderr.on("data", (part) => this.said.push(String(part)));
        for (let tries = 0; ; tries++) {
            const up = await this.send("GET", "/").then(
                () => true,
                () => false,
            );
            if (up) return;
            if (tries === 100 || this.child.exitCode !== null) {
                throw new Error(`the sync server did not start: ${this.said.join("")}`);
            }
            await new Promise((done) => setTimeout(done, 100));
        }
    }

    // Ends the process that this object started.
    stop() {
        this.child?.kill();
    }

    command(...words) {
        const done = spawnSync(RelayServer.EXE, words, { env: this.env(), encoding: "utf8" });
        if (done.status !== 0) throw new Error(`folium-server ${words}: ${done.stderr}`);
        return done.stdout.replaceAll("\r", "");
    }

    invite() {
        return this.command("invite").trim().split(" ").pop();
    }

    send(method, route, key, body = "", open = false) {
        return new Promise((done, failed) => {
            const request = http.request(
                {
                    host: "127.0.0.1",
                    port: this.port,
                    method,
                    path: route,
                    agent: false,
                    headers: {
                        "content-length": Buffer.byteLength(body),
                        ...(key && { authorization: `Bearer ${key}` }),
                    },
                },
                (response) => {
                    if (open) return done({ status: response.statusCode, request, response });
                    let text = "";
                    response.on("data", (part) => (text += part));
                    response.on("end", () => done({ status: response.statusCode, text }));
                },
            );
            request.on("error", failed);
            request.end(body);
        });
    }

    // Joins with the code and listens on the channel of the repo with this first commit and
    // this remote address, so it may ring there and it hears the rings of the others.
    async member(code, first, address) {
        const joined = await this.send("POST", "/join", null, JSON.stringify({ code }));
        if (joined.status !== 200) throw new Error(`join: ${joined.status}`);
        const { key } = JSON.parse(joined.text);
        const channel = RelayServer.channel(first, address);
        const body = JSON.stringify({ channels: [channel] });
        const stream = await this.send("POST", "/listen", key, body, true);
        if (stream.status !== 200) throw new Error(`listen: ${stream.status}`);
        const member = {
            rings: 0,
            ring: async () => {
                const { status } = await this.send("POST", `/ring/${channel}`, key);
                if (status !== 204) throw new Error(`ring: ${status}`);
            },
            close: () => stream.request.destroy(),
        };
        let rest = "";
        stream.response.on("data", (part) => {
            const lines = (rest + part).split("\n");
            rest = lines.pop();
            member.rings += lines.filter((line) => line === channel).length;
        });
        stream.response.on("error", () => {});
        return member;
    }

    // The same name that Folium works out for a repo with a remote that has a host and a path,
    // or a folder of this computer.
    static channel(first, address) {
        const lower = address.trim().toLowerCase();
        const [, host, rest] = lower.match(/^[a-z]+:\/\/(?:[^/@]*@)?([^/]*)\/(.*)$/) ?? [
            "",
            "",
            lower,
        ];
        const trimmed = rest.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
        const named = `${host}/${trimmed}`;
        return crypto.createHmac("sha256", first).update(named).digest("hex").slice(0, 48);
    }
}
