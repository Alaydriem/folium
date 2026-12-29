import { spawnSync } from "node:child_process";
import fs from "node:fs";

export class SyncFlow {
    name = "sync two clones with a conflict";

    async clone(s, name, remote) {
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        await s.page.getByRole("button", { name: "Clone a notebook" }).first().click();
        // The settings behind the form have a field of the same name.
        await s.page
            .getByRole("dialog")
            .getByRole("textbox", { name: "Address", exact: true })
            .fill(remote);
        await s.page.getByRole("textbox", { name: "Folder" }).fill(s.folder(name));
        await s.page.getByRole("button", { name: "Clone", exact: true }).click();
        const repo = await s.until(`the clone ${name}`, async () =>
            (await s.app.invoke("list_repos")).find((one) => one.name === name),
        );
        s.repos[name] = repo;
        // The page of the new notebook shows. The list is on the page of the device.
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        // The side panel has a button with the name of the repo too.
        await s.page
            .getByRole("main")
            .getByRole("button", { name: new RegExp(`^${name}`) })
            .first()
            .click();
        const on = s.page.getByRole("switch", { name: "Sync", exact: true });
        if (!(await on.isChecked())) await on.click();
        await s.until("sync on", async () => {
            const found = (await s.app.invoke("list_repos")).find((one) => one.id === repo.id);
            return found.settings.sync_on;
        });
    }

    state(s, name) {
        return s.app.invoke("get_sync_state", { repo_id: s.repos[name].id });
    }

    async tab(s, name) {
        await s.useRepo(name);
        await s.sidebar().getByRole("status").getByRole("button").click();
        // The line leads to the notebook with the worst problem, which must be this one or none.
        await s.page
            .getByRole("main")
            .getByText(name, { exact: true })
            .locator("visible=true")
            .first()
            .waitFor();
    }

    // Presses "Sync now" in the sync tab of the repo and waits for the end of that run.
    async sync(s, name) {
        await this.tab(s, name);
        await s.until(
            "no sync that runs",
            async () => (await this.state(s, name)).kind !== "Running",
        );
        const before = await this.state(s, name);
        const button = s.page.getByRole("button", { name: "Sync now" }).locator("visible=true");
        if (await button.count()) await button.first().click();
        return s.until(
            `the end of a sync of ${name}`,
            async () => {
                const now = await this.state(s, name);
                if (now.kind === "Running") return null;
                if (now.kind === "Idle" && now.at_ms === before.at_ms) return null;
                return now;
            },
            30000,
        );
    }

    async edit(s, repo, from, to) {
        await s.openNote(repo, "Shared.md");
        await s.editor().getByText(from).click();
        await s.page.keyboard.press("Home");
        await s.page.keyboard.press("Shift+End");
        await s.page.keyboard.type(to);
        await s.until("the edit in the file", () => s.read(repo, "Shared.md").includes(to));
    }

    async run(s) {
        const remote = s.folder("remote.git");
        const made = spawnSync("git", ["init", "--bare", "--initial-branch=main", remote]);
        s.check(made.status === 0, "no bare repo");
        await s.app.invoke("set_app_settings", {
            settings: {
                ...(await s.app.invoke("get_app_settings")),
                author_name: "E2E",
                author_email: "e2e@example.invalid",
            },
        });
        await this.clone(s, "desk", remote);
        s.write("desk", "Shared.md", "Water on Monday.\n");
        for (let at = 0; at < 30; at++) s.write("desk", `Bulk/Seed ${at}.md`, `Seed ${at}.\n`);
        await s.page.waitForTimeout(800);
        let state = await this.sync(s, "desk");
        s.check(state.kind === "Idle", `desk after its first sync: ${JSON.stringify(state)}`);
        await this.clone(s, "laptop", remote);
        await s.until("the note in the second clone", () => s.read("laptop", "Shared.md"));

        // Leaving a note syncs it at once, so both rest until both are changed.
        for (const name of ["desk", "laptop"]) await s.syncOn(name, false);
        await this.edit(s, "laptop", "Water on Monday.", "Water on Tuesday.");
        await this.edit(s, "desk", "Water on Monday.", "Water on Friday.");
        await s.syncOn("desk", true);
        await this.sync(s, "desk");
        await s.syncOn("laptop", true);
        state = await this.sync(s, "laptop");
        s.check(
            state.kind === "NeedsYou" && state.conflicts.length === 1,
            `no conflict: ${JSON.stringify(state).slice(0, 300)}`,
        );
        await this.tab(s, "laptop");
        await s.page.getByRole("heading", { name: "Shared changed in two places" }).waitFor();
        await s.shot("sync-conflict");
        await s.page.getByRole("button", { name: "Keep both lines" }).click();
        await s.until(
            "both lines in the note",
            () => {
                const text = s.read("laptop", "Shared.md");
                return text.includes("Tuesday") && text.includes("Friday");
            },
            20000,
        );
        s.check(!/^(<<<<<<<|>>>>>>>)/m.test(s.read("laptop", "Shared.md")), "conflict marks");
        await s.until(
            "the end of the conflict",
            async () => {
                const now = await this.state(s, "laptop");
                return now.kind === "Idle";
            },
            30000,
        );
        // The answer is sent by the next sync.
        await this.sync(s, "laptop");
        await this.sync(s, "desk");
        await s.until("both lines in the first clone", () => {
            const text = s.read("desk", "Shared.md");
            return text.includes("Tuesday") && text.includes("Friday");
        });
        const copies = fs.readdirSync(s.repos.desk.root).filter((name) => name.includes("(from "));
        s.check(copies.length === 0, `the copy of the conflict stays: ${copies.join(", ")}`);
        s.check(fs.existsSync(s.file("desk", "Bulk/Seed 29.md")), "a file went in the sync");
    }
}
