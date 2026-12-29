import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// The history of a note in a notebook that is only on this device.
export class VersionsFlow {
    name = "history of a note";

    static HOUR = 3600_000;
    static NOTE = "Beds/Greenhouse.md";
    static OLD = "Glasshouse.md";
    static TEXTS = [
        "# Greenhouse\n\nThe tomatoes stand by the door.\n",
        "# Greenhouse\n\nThe tomatoes stand by the door.\n\nThe glass holds the heat all evening.\n",
        "# Greenhouse\n\nThe tomatoes stand by the door.\n\nThe glass holds the heat until midnight.\n\n- open the window at ten\n- water in the morning\n",
    ];

    git(root, args, at = Date.now()) {
        const date = new Date(at).toISOString();
        const who = ["-c", "user.name=Made Up", "-c", "user.email=made-up@example.invalid"];
        const done = spawnSync("git", ["-C", root, ...who, ...args], {
            encoding: "utf8",
            env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        });
        if (done.status !== 0) throw new Error(`git ${args[0]}: ${done.stderr}`);
        return done.stdout.trim();
    }

    commit(root, device, at) {
        this.git(root, ["add", "-A"], at);
        this.git(root, ["commit", "-q", "-m", `Update\n\nFolium-Device: ${device}`], at);
    }

    versions(root) {
        return Number(this.git(root, ["rev-list", "--count", "HEAD"]));
    }

    async run(s) {
        const settings = await s.app.invoke("get_app_settings");
        await s.app.invoke("set_app_settings", {
            settings: {
                ...settings,
                author_name: "Made Up",
                author_email: "made-up@example.invalid",
            },
        });
        const root = this.prepare(s, settings.device_name);
        const repo = await s.app.invoke("add_repo", { request: { kind: "Open", root } });
        s.repos[repo.name] = repo;
        await s.reload();
        await this.local(s, repo);
        await this.pause(s, root);
        await this.look(s);
        await this.back(s);
        await this.soon(s);
        await this.renamed(s);
        await s.syncOn(repo.name, false);
    }

    prepare(s, device) {
        const root = s.folder("allotment");
        const [first, second, third] = VersionsFlow.TEXTS;
        const put = (name, text) => {
            fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
            fs.writeFileSync(path.join(root, name), text);
        };
        const ago = (hours) => Date.now() - hours * VersionsFlow.HOUR;
        fs.mkdirSync(root, { recursive: true });
        this.git(root, ["init", "-q", "--initial-branch=main"]);
        put(VersionsFlow.OLD, first);
        put("Shed.md", "# Shed\n\nThe rake hangs on the left.\n");
        this.commit(root, "Phone", ago(76));
        put(VersionsFlow.OLD, second);
        this.commit(root, device, ago(50));
        fs.mkdirSync(path.join(root, "Beds"));
        this.git(root, ["mv", VersionsFlow.OLD, VersionsFlow.NOTE]);
        this.commit(root, device, ago(49));
        put(VersionsFlow.NOTE, third);
        this.commit(root, "Phone", ago(26));
        return root;
    }

    async local(s, repo) {
        await s.until("a notebook that is only on this device", async () => {
            const state = await s.app.invoke("get_sync_state", { repo_id: repo.id });
            return state.kind === "Idle" && state.local;
        });
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        await s.page
            .getByRole("main")
            .getByRole("button", { name: new RegExp(`^${repo.name}`) })
            .first()
            .click();
        await s.page.getByRole("switch", { name: "Keep versions", exact: true }).waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("pc-local");
    }

    // A pause makes no version, and leaving the note does.
    async pause(s, root) {
        await s.openNote("allotment", "Shed.md");
        const before = this.versions(root);
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type("The spade is new.");
        await s.until("the words on the disk", () =>
            s.read("allotment", "Shed.md").includes("The spade is new."),
        );
        await s.sleep(40_000);
        s.check(this.versions(root) === before, "a pause of 40 seconds made a version");
        await s.openNote("allotment", VersionsFlow.NOTE);
        await s.until("a version after the note was left", () => this.versions(root) > before);
        s.check(this.versions(root) === before + 1, "more than one version for one leave");
    }

    list(s) {
        return s.page.getByRole("list", { name: "Versions" }).locator("visible=true");
    }

    async look(s) {
        await s.menu(await s.row(VersionsFlow.NOTE), "History");
        const rows = this.list(s).getByRole("button");
        await s.until("three versions", async () => (await rows.count()) === 3);
        s.note((await rows.allInnerTexts()).map((text) => text.replaceAll("\n", ", ")).join(" | "));
        await s.until("the marks of the newest version", async () => {
            const added = await s.page.locator("ins:visible").allInnerTexts();
            return added.join("").includes("until midnight");
        });
        const removed = await s.page.locator("del:visible").allInnerTexts();
        s.check(removed.join("") === "all evening", `removed: ${JSON.stringify(removed)}`);
        await s.page.waitForTimeout(400);
        await s.shot("pc-newest");
        // The version from before the rename.
        await rows.nth(1).click();
        await s.until("the marks of the version before", async () => {
            const added = await s.page.locator("ins:visible").allInnerTexts();
            return added.join("").includes("all evening");
        });
        await s.page.waitForTimeout(400);
        await s.shot("pc-version");
    }

    async back(s) {
        const [, second, third] = VersionsFlow.TEXTS;
        const text = () => s.read("allotment", VersionsFlow.NOTE).replaceAll("\r\n", "\n");
        const bring = () => s.page.getByRole("button", { name: "Bring back this version" }).click();
        await bring();
        await s.until("the older text in the note", () => text() === second);
        await s.titled("Greenhouse");
        await s.until("the older text on the page", async () =>
            (await s.editor().innerText()).includes("all evening"),
        );
        await s.shot("pc-undo");
        await s.page.getByRole("button", { name: "Undo" }).click();
        await s.until("the newer text again", () => text() === third);

        await s.menu(await s.row(VersionsFlow.NOTE), "History");
        const rows = this.list(s).getByRole("button");
        await s.until("the list again", async () => (await rows.count()) === 3);
        await rows.nth(1).click();
        await bring();
        await s.until("the older text once more", () => text() === second);
        await s.app.invoke("sync_now", { repo_id: s.repos.allotment.id });
        await s.menu(await s.row(VersionsFlow.NOTE), "History");
        await s.until("the version that came back as the newest", async () => {
            const newest = await rows.first().innerText();
            return (await rows.count()) === 4 && newest.includes("as it is now");
        });
        await s.page.waitForTimeout(400);
        await s.shot("pc-back");
    }

    // The words of a moment ago stay in the list when the version before them comes back.
    async soon(s) {
        const rows = this.list(s).getByRole("button");
        await s.menu(await s.row("Shed.md"), "History");
        await s.until("both versions of the shed", async () => (await rows.count()) === 2);
        await rows.nth(1).click();
        await s.page.getByRole("button", { name: "Bring back this version" }).click();
        await s.until("the shed without the spade", () => {
            return !s.read("allotment", "Shed.md").includes("The spade is new.");
        });
        await s.app.invoke("sync_now", { repo_id: s.repos.allotment.id });
        await s.menu(await s.row("Shed.md"), "History");
        await s.until("three versions of the shed", async () => (await rows.count()) === 3);
        await rows.nth(1).click();
        await s.until("the spade in its version", async () => {
            const added = await s.page.locator("ins:visible").allInnerTexts();
            return added.join("").includes("The spade is new.");
        });
        await s.page.waitForTimeout(400);
        await s.shot("pc-soon");
    }

    // Right after a rename the versions from under the old name show.
    async renamed(s) {
        const row = await s.row("Shed.md");
        await row.focus();
        await s.page.keyboard.press("F2");
        await s.dialog().locator("input").fill("Tool shed");
        await s.answer("Rename note");
        await s.until("the renamed file", () => s.read("allotment", "Tool shed.md"));
        await s.menu(await s.row("Tool shed.md"), "History");
        const rows = this.list(s).getByRole("button");
        await s.until("the versions after the rename", async () => (await rows.count()) === 3);
        await s.shot("pc-renamed");
    }
}
