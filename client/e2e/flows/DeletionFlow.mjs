import fs from "node:fs";

export class DeletionFlow {
    name = "stopped mass deletion";

    constructor(sync) {
        this.sync = sync;
    }

    there(s, repo) {
        return fs.readdirSync(s.file(repo, "Bulk")).length;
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
        const keep = s.page.getByRole("button", { name: "Keep the files in this repo" });
        await keep.waitFor();
        await s.shot("deletion-stopped");
        await keep.click();
        await s.until("the files back", () => this.there(s, "desk") === 30, 30000);
        await this.sync.sync(s, "laptop");
        s.check(this.there(s, "laptop") === 30, `the other clone has ${this.there(s, "laptop")}`);
    }
}
