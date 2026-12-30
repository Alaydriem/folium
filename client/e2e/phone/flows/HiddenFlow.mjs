// A notebook that is not in the view still opens in the list of files, and no row moves when the
// eye is pressed.
export class HiddenFlow {
    name = "hidden notebook";

    async run(w) {
        const page = await w.phone.page();
        const all = await page.invoke("list_repos");
        const { settings } = all.find((one) => one.id === w.repo.id);
        await page.invoke("update_repo", { repo_id: w.repo.id, name: "Garden", settings });
        const other = await page.invoke("add_repo", { request: { kind: "New", root: null } });
        const request = { repo_id: other.id, name: "Kitchen", settings: other.settings };
        await page.invoke("update_repo", request);
        await page.invoke("create_note", { repo_id: other.id, folder: null, name: "Bread" });
        w.phone.leavePage();
        w.phone.shell("am", "force-stop", w.phone.package);
        w.phone.open();
        await w.sleep(4000);
        const fresh = await w.phone.page();
        await fresh.press("Files");
        await fresh.until("two notebooks", async () => (await this.rows(fresh)).length === 2);

        // Both are closed, so that every row is in view.
        for (const { name, open } of await this.rows(fresh)) {
            if (open) await this.press(fresh, name);
        }
        await w.sleep(800);
        const before = await this.rows(fresh);
        w.picture("eye-before");
        await fresh.press("Hide Kitchen");
        await fresh.until("the button Show Kitchen", () =>
            fresh.evaluate(() => !!document.querySelector('[aria-label="Show Kitchen"]')),
        );
        await w.sleep(800);
        const after = await this.rows(fresh);
        w.picture("eye-after");
        w.say(`before ${JSON.stringify(before)}`);
        w.say(`after ${JSON.stringify(after)}`);
        for (const [at, { name, top, height }] of before.entries()) {
            w.check(
                after[at].top === top && after[at].height === height,
                `the row ${name} moved from ${top} to ${after[at].top}`,
            );
        }

        await this.press(fresh, "Kitchen");
        await fresh.until("the files of the hidden notebook", () => this.file(fresh, "Bread"));
        w.check(
            await fresh.evaluate(() => !!document.querySelector('[aria-label="Show Kitchen"]')),
            "opening the notebook brought it back into the view",
        );
        await w.sleep(800);
        w.picture("hidden-open");
        await fresh.press("Bread");
        await fresh.until("the note", () =>
            fresh.evaluate(() =>
                [...document.querySelectorAll(".cm-content")].some((one) => one.checkVisibility()),
            ),
        );
        w.sound();
    }

    rows(page) {
        return page.evaluate(() =>
            [...document.querySelectorAll("section.files [data-notebook]")].map((row) => {
                const box = row.getBoundingClientRect();
                const open = row.querySelector("[aria-expanded]") ?? row;
                return {
                    name: row.querySelector(".name").textContent.trim(),
                    top: Math.round(box.top),
                    height: Math.round(box.height),
                    open: open.getAttribute("aria-expanded") === "true",
                };
            }),
        );
    }

    press(page, name) {
        return page.evaluate((wanted) => {
            const row = [...document.querySelectorAll("section.files [data-notebook]")].find(
                (one) => one.querySelector(".name").textContent.trim() === wanted,
            );
            const button = row.matches("[aria-expanded]")
                ? row
                : row.querySelector("[aria-expanded]");
            button.click();
        }, name);
    }

    file(page, name) {
        return page.evaluate(
            (wanted) =>
                [...document.querySelectorAll("section.files [role=treeitem]")].some(
                    (one) => one.checkVisibility() && one.innerText.includes(wanted),
                ),
            name,
        );
    }
}
