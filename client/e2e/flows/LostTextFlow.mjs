import fs from "node:fs";

export class LostTextFlow {
    name = "text is not lost";

    static LINKS = 200;

    // Every word that was typed and is not in the text.
    missing(words, text) {
        const found = new Set((text ?? "").split(/\s+/));
        return words.filter((word) => !found.has(word));
    }

    short(words) {
        return words.length ? `${words.length} words, first ${words.slice(0, 3).join(" ")}` : "";
    }

    async place(s, relative) {
        await s.openNote("garden", relative);
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
    }

    // The file goes from outside while the person types without a pause.
    async deleted(s) {
        const relative = "Notes/Kept words.md";
        s.write("garden", relative, "Start.\n");
        await s.page.waitForTimeout(1000);
        await this.place(s, relative);
        const words = Array.from({ length: 60 }, (_, at) => `d${at}`);
        for (const [at, word] of words.entries()) {
            await s.page.keyboard.type(` ${word}`, { delay: 25 });
            if (at === 30) fs.rmSync(s.file("garden", relative));
        }
        await s.page.waitForTimeout(4000);
        await s.shot("text-after-delete");
        const screen = await s.page.evaluate(
            () =>
                [...document.querySelectorAll(".screen")].find((one) => !one.hidden)?.innerText ??
                "",
        );
        const faults = [];
        const unseen = this.missing(words, screen);
        if (unseen.length) faults.push(`deleted file: not on screen ${this.short(unseen)}`);
        const file = s.read("garden", relative);
        if (file === null) faults.push("deleted file: no file after 4 s");
        else if (this.missing(words, file).length) {
            faults.push(`deleted file: not in the file ${this.short(this.missing(words, file))}`);
        }
        return faults;
    }

    // The person types while a rename of the open note runs.
    async renamed(s) {
        const from = "Notes/Moving words.md";
        const to = "Notes/Moved words.md";
        s.write("garden", from, "Start.\n");
        for (let at = 0; at < LostTextFlow.LINKS; at++) {
            s.write("garden", `Linked/Link ${at}.md`, `See [[Moving words]] ${at}.\n`);
        }
        await s.page.waitForTimeout(3000);
        await this.place(s, from);
        const row = await s.row(from);
        await row.focus();
        await s.page.keyboard.press("F2");
        await s.dialog().locator("input").fill("Moved words");
        await s.answer("Rename note");
        const started = Date.now();
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        const words = [];
        let done = null;
        // The words that an editor showed just after they were typed.
        const shown = [];
        const tab = s.page.getByRole("tab", { name: /Moved words/ });
        while (words.length < 400) {
            const word = `r${words.length}`;
            words.push(word);
            await s.page.keyboard.type(` ${word}`, { delay: 15 });
            const text = await s.page.evaluate(
                () => document.querySelector(".screen:not([hidden]) .cm-content")?.innerText,
            );
            if (!this.missing([word], text).length) shown.push(word);
            if (s.read("garden", to) !== null && (await tab.count())) {
                done = Date.now() - started;
                break;
            }
        }
        await s.page.waitForTimeout(4000);
        await s.shot("text-after-rename");
        s.note(`the rename took ${done} ms with ${words.length} words typed meanwhile`);
        const faults = [];
        // Without a word in the editor the run would prove nothing about the file.
        if (!shown.length) faults.push("rename: no typed word reached an editor");
        s.note(
            `of those the editor showed ${shown.length}; ` +
                `${shown.filter((word) => this.missing([word], s.read("garden", to)).length).length} ` +
                "of the shown ones are not in the file",
        );
        const file = s.read("garden", to);
        if (file === null) faults.push("rename: no file at the new name");
        else if (this.missing(words, file).length) {
            faults.push(`rename: not in the new file ${this.short(this.missing(words, file))}`);
        }
        const old = s.read("garden", from);
        if (old !== null) faults.push(`rename: the old name is back with "${old.slice(0, 40)}"`);
        return faults;
    }

    async run(s) {
        await s.useRepo("garden");
        const faults = await this.renamed(s);
        // A note that is gone can hold its tab, so the next part starts in a new app.
        await s.restart();
        await s.reset();
        faults.push(...(await this.deleted(s)));
        s.check(faults.length === 0, faults.join("; "));
    }
}
