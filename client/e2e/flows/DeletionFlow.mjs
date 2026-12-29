import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { SlowGitServer } from "../lib/SlowGitServer.mjs";

export class DeletionFlow {
    name = "stopped mass deletion";

    // How long the remote waits before each reply, so that the card can be seen at work.
    static WAIT = 8000;
    static WORK = "Keeping 25 files…";

    constructor(sync) {
        this.sync = sync;
    }

    there(s, repo) {
        return fs.readdirSync(s.file(repo, "Bulk")).length;
    }

    // Puts the remote of the clone behind a server that answers late. Gives the way back.
    async late(s, repo) {
        const remote = s.folder("remote.git");
        const git = (...args) => {
            const done = spawnSync("git", args, { encoding: "utf8" });
            s.check(done.status === 0, `git ${args.join(" ")}: ${done.stderr}`);
            return done.stdout.trim();
        };
        git("-C", remote, "config", "http.receivepack", "true");
        const root = s.repos[repo].root;
        const before = git("-C", root, "remote", "get-url", "origin");
        const backend = new SlowGitServer(s.run);
        const server = http.createServer((request, response) => {
            setTimeout(() => backend.backend(request, response), DeletionFlow.WAIT);
        });
        await new Promise((done) => server.listen(0, "127.0.0.1", done));
        const url = `http://127.0.0.1:${server.address().port}/remote.git`;
        git("-C", root, "remote", "set-url", "origin", url);
        return () => {
            git("-C", root, "remote", "set-url", "origin", before);
            server.closeAllConnections();
            server.close();
        };
    }

    // The card while its answer runs, with the bar and its words, at this size.
    async working(s, size, name) {
        await s.size(size);
        const bar = s.page.getByRole("progressbar", { name: DeletionFlow.WORK });
        await bar.scrollIntoViewIfNeeded();
        const words = s.page.getByRole("status").filter({ hasText: DeletionFlow.WORK });
        s.check(await bar.isVisible(), `no bar for ${name}`);
        s.check(await words.isVisible(), `no words for ${name}`);
        await s.shot(name);
        s.check(await bar.isVisible(), `the bar went before the picture ${name}`);
    }

    async run(s) {
        s.check(s.repos.laptop, "needs the clones of the sync flow");
        for (let at = 0; at < 25; at++) fs.rmSync(s.file("desk", `Bulk/Seed ${at}.md`));
        await s.page.waitForTimeout(800);
        const state = await this.sync.sync(s, "desk");
        s.check(
            state.kind === "NeedsYou" && state.deletions,
            `the sync did not stop: ${JSON.stringify(state).slice(0, 200)}`,
        );
        await this.sync.tab(s, "desk");
        const keep = s.page.getByRole("button", { name: "Keep the files in this notebook" });
        await keep.waitFor();
        await s.shot("deletion-stopped");
        const back = await this.late(s, "desk");
        try {
            await keep.click();
            const bar = s.page.getByRole("progressbar", { name: DeletionFlow.WORK });
            await bar.waitFor();
            await this.working(s, null, "deletion-working");
            await this.working(s, [390, 844], "deletion-working-phone");
            await s.size(null);
            await s.until("the files back", () => this.there(s, "desk") === 30, 60000);
            await bar.waitFor({ state: "detached", timeout: 60000 });
        } finally {
            back();
        }
        await this.sync.sync(s, "laptop");
        s.check(this.there(s, "laptop") === 30, `the other clone has ${this.there(s, "laptop")}`);
    }
}
