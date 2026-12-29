import { spawnSync } from "node:child_process";
import path from "node:path";
import { GitServer } from "../GitServer.mjs";

// By touch, from the first start: a new notebook, then its server, which is away at first.
export class SetupFlow {
    name = "set up sync from the first start";

    // The app starts with no notebook.
    empty = true;

    static QUESTION = "Show a notification when sync fails?";

    async run(w) {
        const page = await w.phone.page();
        await this.create(w, page);
        await this.connect(w, page);
        w.sound();
    }

    seen(page, words) {
        return page.until(words, async () => (await page.text()).includes(words));
    }

    field(page, label) {
        return page.until(`the field ${label}`, () =>
            page.evaluate((name) => {
                const found = [...document.querySelectorAll(`input[aria-label="${name}"]`)].find(
                    (one) => one.checkVisibility() && !one.closest("[inert]"),
                );
                found?.focus();
                found?.select();
                return !!found;
            }, label),
        );
    }

    // Takes the place of what the field holds, as a keyboard does.
    async fill(page, label, text) {
        await this.field(page, label);
        await page.send("Input.insertText", { text });
    }

    // A picture with no cursor and no keyboard in it.
    async shoot(w, page, name) {
        await page.evaluate(() => document.activeElement?.blur());
        await w.sleep(800);
        w.picture(name);
    }

    // Nothing that shows may end right of the screen.
    async fits(w, page, name) {
        const over = await page.evaluate(() =>
            [...document.body.querySelectorAll("*")]
                .filter((one) => !one.ownerSVGElement && !one.closest("[inert]"))
                .filter((one) => one.checkVisibility({ visibilityProperty: true }))
                .filter((one) => one.getBoundingClientRect().right > window.innerWidth + 0.5)
                .map((one) => `${one.tagName} ${one.textContent.trim().slice(0, 40)}`),
        );
        w.check(!over.length, `${name}: right of the screen: ${over.join(", ")}`);
    }

    async create(w, page) {
        await this.seen(page, "Start your notebook");
        await this.shoot(w, page, "start-c1");
        await this.fits(w, page, "start-c1");
        await page.press("Start a notebook");

        await this.fill(page, "Name", "Garden");
        await page.press("Plant");
        await page.evaluate(() => document.querySelector('input[aria-label="Green"]').click());
        await this.seen(page, "Git writes them into the history of this notebook.");
        await this.shoot(w, page, "start-c2");
        await this.fill(page, "Your name", "Made Up");
        await this.fill(page, "Your email address", "made-up@example.invalid");
        await page.until("Create is on", () =>
            page.evaluate(() => !document.querySelector('button[type="submit"]').disabled),
        );
        await page.press("Create");

        await this.seen(page, "Your notebook is ready");
        // The question about notifications can come over the page a moment later.
        await w.sleep(1500);
        if ((await page.text()).includes(SetupFlow.QUESTION)) {
            w.say("the question about notifications came up after Create");
            await page.press("Not now");
            await page.until(
                "no question",
                async () => !(await page.text()).includes(SetupFlow.QUESTION),
            );
        }
        await this.seen(page, "Tap the plus and write your first note.");
        await this.seen(page, "Only on this device");
        await this.shoot(w, page, "start-c3");
        await this.fits(w, page, "start-c3");
        const [repo] = await page.invoke("list_repos");
        w.check(repo?.name === "Garden", `the notebook is ${repo?.name}`);
        w.repo = repo;
    }

    async connect(w, page) {
        await page.invoke("create_note", { repo_id: w.repo.id, folder: null, name: "Beans" });
        const bare = path.join(w.server.folder, "new.git");
        w.server.git(w.server.folder, "init", "-q", "--bare", "--initial-branch=main", bare);
        const url = w.server.url.replace("garden.git", "new.git");

        await page.press("Set up sync");
        await this.seen(page, "Make an empty repository at the git server that you use.");
        await this.shoot(w, page, "setup-c5");

        await w.server.stop();
        await this.fill(page, "Address", url);
        await this.fill(page, "Access token", GitServer.TOKEN);
        await page.press("Connect");
        await page.until(
            "the server is not reached",
            async () => (await page.text()).includes("Folium cannot reach 10.0.2.2."),
            60_000,
        );
        const saved = await page.invoke("repo_address", { repo_id: w.repo.id });
        w.check(!saved, "an address is saved after a fault");
        await this.shoot(w, page, "setup-c9");

        await w.server.start();
        await page.press("Try again");
        const branch = await w.until("sync on", async () => {
            const all = await page.invoke("list_repos");
            const { settings } = all.find(({ id }) => id === w.repo.id);
            return settings.sync_on && settings.sync_branch;
        });
        await w.until("the note on the server", () => {
            const args = ["--git-dir", bare, "show", `${branch}:Beans.md`];
            return spawnSync("git", args, { encoding: "utf8" }).status === 0;
        });
        // A phone goes back to the files once the setup is done.
        await page.until("the files", () =>
            page.evaluate(() => {
                const files = document.querySelector("section.files");
                const shown = files?.checkVisibility() && !files.closest("[inert]");
                return shown && !files.innerText.includes("Set up sync");
            }),
        );
        await this.shoot(w, page, "setup-c7");
        const said = (await page.text()).includes("In sync");
        w.say(said ? 'the line says "In sync"' : 'the line does not say "In sync"');
    }
}
