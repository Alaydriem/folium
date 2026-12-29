import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { NoteFiles } from "../lib/NoteFiles.mjs";

export class InfoFlow {
    name = "info of a note";

    static NOTE = [
        "Fill the barrel after rain. Then water the [[Tomato]] and the [[Bean]] at night.",
        "",
        "## Week",
        "",
        "- [ ] Look at the hose, see [[Hose care]]",
        "- [ ] Print the [[Garden plan.html]]",
        "",
        "![[barrel.png]]",
        "",
        "The old map is gone: [[map.png]]",
        "",
    ].join("\n");
    // A picture of one grey dot.
    static DOT =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNsaGj4DwAFhAKAjM1mJgAAAABJRU5ErkJggg==";

    git(root, args, at) {
        const who = ["-c", "user.name=Tester", "-c", "user.email=tester@example.invalid"];
        const env = { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at };
        const done = spawnSync("git", [...who, ...args], { cwd: root, env, encoding: "utf8" });
        if (done.status !== 0) throw new Error(`git ${args[0]}: ${done.stderr}`);
    }

    async add(s) {
        const root = s.folder("facts");
        s.repos.facts = { root };
        s.write("facts", "Water plan.md", InfoFlow.NOTE);
        for (const name of ["Tomato", "Bean"]) s.write("facts", `Plants/${name}.md`, "Full sun.\n");
        s.write("facts", "Garden plan.html", "<!doctype html><title>Plan</title><p>Beds</p>\n");
        s.write("facts", "barrel.png", Buffer.from(InfoFlow.DOT, "base64"));
        this.git(root, ["init", "-q", "--initial-branch=main"]);
        this.git(root, ["add", "-A"]);
        this.git(root, ["commit", "-qm", "first"], "2025-07-14T09:00:00+0000");
        await s.addRepo(root);
        // After the notebook is added, because adding it makes a version of what is there.
        fs.writeFileSync(path.join(root, "New bed.md"), "Dig here.\n");
        return root;
    }

    panel(s) {
        return s.page.getByRole("region", { name: "Note details" }).locator("visible=true");
    }

    button(s) {
        return s.page
            .getByRole("button", { name: "Note details", exact: true })
            .locator("visible=true");
    }

    // The value of one fact, such as "12 / 840".
    async fact(s, label) {
        const row = this.panel(s).locator(".fact", { hasText: label });
        return (await row.locator("dd").innerText()).replace(/\s+/g, " ").trim();
    }

    says(s, label, wanted) {
        return s.until(`${label}: ${wanted}`, async () => (await this.fact(s, label)) === wanted);
    }

    async run(s) {
        const root = await this.add(s);
        const before = NoteFiles.read(root);
        await s.size([1440, 900]);
        await s.openNote("facts", "Water plan.md");
        await this.says(s, "Created", "14 July 2025");
        await this.says(s, "Updated", "14 July 2025");
        await this.says(s, "Lines", "11");
        const list = (await this.panel(s).innerText()).replace(/\s+/g, " ");
        for (const part of ["Media 2 barrel.png map.png", "files 4 Tomato Bean Hose care Garden"]) {
            s.check(list.includes(part), `not in the panel: ${part}`);
        }
        await s.shot("info-1440");

        const words = await this.fact(s, "Words");
        await s.editor().click({ position: { x: 5, y: 10 } });
        await s.page.keyboard.press("Control+Home");
        for (let at = 0; at < 3; at++) await s.page.keyboard.press("Control+Shift+ArrowRight");
        await this.says(s, "Words", `3 / ${words}`);
        await s.shot("selection-1440");
        await s.page.keyboard.press("Home");
        await this.says(s, "Words", words);

        await s.page.getByRole("tab", { name: "Relations", exact: true }).click();
        await s.page.getByRole("region", { name: "Relations" }).waitFor();
        await s.page.waitForTimeout(800);
        await s.shot("relations-1440");
        await s.page.getByRole("tab", { name: "Info", exact: true }).click();

        for (const [width, height] of [
            [1180, 820],
            [820, 1180],
            [390, 844],
        ]) {
            await s.size([width, height]);
            await s.until("no panel", async () => (await this.panel(s).count()) === 0);
            await this.button(s).click();
            await this.says(s, "Created", "14 July 2025");
            await s.page.waitForTimeout(400);
            await s.shot(`info-${width}`);
            await s.page.keyboard.press("Escape");
        }
        await s.size([1440, 900]);

        await this.panel(s).getByRole("button", { name: "Tomato" }).click();
        await s.titled("Tomato");
        await s.openNote("facts", "New bed.md");
        await this.says(s, "Created", "No version yet");

        await s.page.getByRole("button", { name: "Close note details" }).click();
        await s.restart();
        await s.size([1440, 900]);
        await s.openNote("facts", "New bed.md");
        await s.page.waitForTimeout(600);
        s.check((await this.panel(s).count()) === 0, "the closed panel is open after a restart");
        await this.button(s).click();
        await this.says(s, "Created", "No version yet");
        await s.size(null);
        const changed = NoteFiles.changed(before, NoteFiles.read(root));
        s.check(changed.length === 0, `note files changed: ${changed}`);
    }
}
