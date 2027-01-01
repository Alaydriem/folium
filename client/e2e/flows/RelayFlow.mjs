import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";
import { RelayServer } from "../lib/RelayServer.mjs";

// The sync server: Folium joins it in the settings, a change goes each way within seconds, and
// Folium leaves. The other side is a plain clone and a second member of the server, because one
// computer runs one Folium.
export class RelayFlow {
    name = "sync server";

    static SOON = 5000;
    // Two looks that the server asks for are at least 10 s apart.
    static QUIET = 11_000;
    // A notebook with no server is looked at every 30 s.
    static USUAL = 45_000;
    static GROUP = "Sync server (optional)";

    constructor(sync) {
        this.sync = sync;
    }

    git(folder, ...args) {
        const done = spawnSync("git", ["-C", folder, ...args], { encoding: "utf8" });
        if (done.status !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
        return done.stdout.trim();
    }

    say(s, line) {
        this.lines.push(`${new Date().toISOString().slice(11, 23)} ${line}`);
        s.note(line);
    }

    // The open connections of the Folium process to the server.
    connections(s, port) {
        const done = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" });
        s.check(done.status === 0, "no list of connections");
        return done.stdout.split("\n").filter((line) => {
            const [, , remote, state, pid] = line.trim().split(/\s+/);
            const to = remote?.endsWith(`:${port}`);
            return to && state === "ESTABLISHED" && Number(pid) === s.app.child.pid;
        }).length;
    }

    // Pictures of the group of the server only: the rest of the settings names the person.
    async pictures(s, name) {
        const group = s.page.getByRole("group", { name: RelayFlow.GROUP });
        for (const [suffix, size] of [
            ["wide", [1280, 800]],
            ["phone", [390, 844]],
        ]) {
            await s.size(size);
            await s.page.waitForTimeout(400);
            await group.scrollIntoViewIfNeeded();
            await group.screenshot({ path: path.join(s.shots, `${name}-${suffix}.png`) });
        }
        await s.size(null);
        await s.page.waitForTimeout(400);
    }

    settings(s) {
        return s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
    }

    // A step that no look of Folium may disturb. A window that gets the focus looks at once, and
    // the windows of other runs hand the focus around. So it gets three tries, and a Folium that
    // always looks fails all of them.
    async undisturbed(s, what, pause, step) {
        for (let number = 1; number <= 3; number++) {
            await s.sleep(pause);
            if (await step(number)) return number;
            this.say(s, `try ${number}: ${what}`);
        }
        s.check(false, what);
    }

    // A change of the other side, sent with no word to anybody.
    change(other, name) {
        this.git(other, "pull", "-q");
        fs.writeFileSync(path.join(other, name), "Seeds to share.\n");
        this.git(other, "add", "-A");
        this.git(other, "commit", "-q", "-m", `from the neighbor: ${name}`);
        this.git(other, "push", "-q");
    }

    async run(s) {
        this.lines = [];
        const server = new RelayServer(s.folder("relay-data"));
        try {
            await server.start();
            await this.steps(s, server);
        } finally {
            server.stop();
            await this.after(s);
            fs.writeFileSync(path.join(s.shots, "relay.txt"), `${this.lines.join("\n")}\n`);
        }
    }

    // The flows after this one have no server and no repo that syncs from here.
    async after(s) {
        const settings = await s.app.invoke("get_app_settings");
        if (settings.relay_address) await s.app.invoke("leave_relay");
        const repo = (await s.app.invoke("list_repos")).find((one) => one.name === "porch");
        if (!repo) return;
        await s.app.invoke("update_repo", {
            repo_id: repo.id,
            name: repo.name,
            settings: { ...repo.settings, sync_on: false },
        });
    }

    async steps(s, server) {
        const remote = s.folder("porch.git");
        const made = spawnSync("git", ["init", "--bare", "--initial-branch=main", remote]);
        s.check(made.status === 0, "no bare repo");
        const seed = s.folder("porch-seed");
        spawnSync("git", ["init", "-q", "--initial-branch=main", seed]);
        fs.writeFileSync(path.join(seed, "Pots.md"), "# Pots\n\nThyme.\n");
        this.git(seed, "add", "-A");
        const author = ["-c", "user.name=Neighbor", "-c", "user.email=neighbor@example.invalid"];
        this.git(seed, ...author, "commit", "-q", "-m", "first pots");
        this.git(seed, "push", "-q", remote, "HEAD:main");
        await s.app.invoke("set_app_settings", {
            settings: {
                ...(await s.app.invoke("get_app_settings")),
                author_name: "E2E",
                author_email: "e2e@example.invalid",
            },
        });
        await this.sync.clone(s, "porch", remote);
        const porch = (await s.app.invoke("list_repos")).find((one) => one.name === "porch");
        await s.app.invoke("update_repo", {
            repo_id: porch.id,
            name: porch.name,
            settings: { ...porch.settings, sync_idle_secs: 2 },
        });
        const first = await this.sync.sync(s, "porch");
        s.check(first.kind === "Idle", `the first sync: ${JSON.stringify(first)}`);
        const other = s.folder("porch-neighbor");
        this.git(s.run, "clone", "-q", remote, other);
        this.git(other, "config", "user.name", "Neighbor");
        this.git(other, "config", "user.email", "neighbor@example.invalid");

        await this.settings(s);
        const address = s.page.getByRole("textbox", { name: "Server address" });
        await address.waitFor();
        await this.pictures(s, "relay-form");
        const own = server.invite();
        await address.fill(server.url);
        await s.page.getByRole("textbox", { name: "Invite code" }).fill(own);
        await s.page.getByRole("button", { name: "Join", exact: true }).click();
        const connected = `Connected to 127.0.0.1:${server.port}`;
        await s.page.getByText(connected).waitFor({ timeout: 20000 });
        this.say(s, `joined through the settings with a code: "${connected}"`);
        await this.pictures(s, "relay-joined");

        const neighbor = await server.member(
            server.invite(),
            this.git(s.repos.porch.root, "rev-list", "--max-parents=0", "HEAD"),
            this.git(s.repos.porch.root, "remote", "get-url", "origin"),
        );
        try {
            await this.both(s, server, neighbor, other, remote);
        } finally {
            neighbor.close();
        }
    }

    async both(s, server, neighbor, other, remote) {
        const arrived = (name) => s.read("porch", name) !== null;
        // After the pause the look at the start of the connection is over, and the next one can go
        // at once.
        const early = "the change came with no ring";
        const sent = await this.undisturbed(s, early, RelayFlow.QUIET, async (number) => {
            this.change(other, `Neighbor ${number}.md`);
            await s.sleep(RelayFlow.SOON);
            return !arrived(`Neighbor ${number}.md`);
        });
        let from = Date.now();
        await neighbor.ring();
        await s.until(
            "the change after a ring",
            () => arrived(`Neighbor ${sent}.md`),
            RelayFlow.SOON,
        );
        this.say(
            s,
            `IN   no change for ${RelayFlow.SOON} ms after the push; ` +
                `after the ring it was in the folder in ${Date.now() - from} ms`,
        );

        // A ring of Folium in the same minute would wait at the server for the end of it.
        await s.sleep(Math.max(0, from + RelayServer.GAP - Date.now()));
        const heard = neighbor.rings;
        await s.openNote("porch", "Pots.md");
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type("Basil by the door.");
        await s.until(
            "the push",
            () => this.git(remote, "show", "main:Pots.md").includes("Basil"),
            30000,
        );
        from = Date.now();
        await s.until("the ring of Folium", () => neighbor.rings > heard, RelayFlow.SOON);
        this.git(other, "pull", "-q");
        const text = fs.readFileSync(path.join(other, "Pots.md"), "utf8");
        s.check(text.includes("Basil"), "the other side has not the line");
        this.say(
            s,
            `OUT  the push of Folium rang the other member, and its clone had the line ` +
                `${Date.now() - from} ms after the push was at the remote`,
        );

        await this.settings(s);
        await s.page.getByRole("button", { name: "Leave", exact: true }).click();
        await s.page.getByRole("textbox", { name: "Server address" }).waitFor({ timeout: 20000 });
        const left = await s.app.invoke("get_app_settings");
        s.check(!left.relay_address, "the address stays");
        const people = server.command("people");
        // Folium was person 1, and a person with no device is off the list.
        s.check(!/^1\s/m.test(people), `the server still knows the device: ${people}`);
        await this.pictures(s, "relay-left");
        const { state } = await s.app.invoke("relay_state");
        s.check(state.kind === "Off", `after Leave: ${state.kind}`);
        const open = this.connections(s, server.port);
        s.check(open === 0, `${open} connections to the server after Leave`);
        // The usual looks go on with no server, and one of them must not pass for a ring. So
        // the ring is sent just after one, with the next one far off.
        const reached = "a ring reached Folium after Leave";
        let rang = 0;
        await this.undisturbed(s, reached, RelayFlow.QUIET, async (number) => {
            await s.sleep(Math.max(0, rang + RelayServer.GAP - Date.now()));
            this.change(other, `Usual ${number}.md`);
            await s.until("the usual look", () => arrived(`Usual ${number}.md`), RelayFlow.USUAL);
            this.change(other, `Later ${number}.md`);
            rang = Date.now();
            await neighbor.ring();
            await s.sleep(RelayFlow.SOON);
            return !arrived(`Later ${number}.md`);
        });
        this.say(s, `Leave: the server has no device of this person, and a ring brought nothing`);
    }
}
