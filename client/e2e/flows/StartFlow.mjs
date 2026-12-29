import { spawnSync } from "node:child_process";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

// The first start of an app with no notebook: a new notebook, its first note and its version.
export class StartFlow {
    name = "first start of a notebook";

    // The run gives this flow an app with no sample notebooks.
    bare = true;

    static LINE = "Beans go in after the frost.";

    // Git on this computer may name a person, and the form would then not ask for the name. The
    // page gets its own fetch, which answers that git has none.
    async unnamed(s) {
        await s.page.evaluate(() => {
            const real = window.fetch;
            window.fetch = (address, options) =>
                String(address).endsWith("/git_identity")
                    ? Promise.resolve(
                          new Response(JSON.stringify({ name: null, email: null }), {
                              headers: {
                                  "Content-Type": "application/json",
                                  "Tauri-Response": "ok",
                              },
                          }),
                      )
                    : real(address, options);
        });
    }

    git(root, ...args) {
        return spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    }

    async run(s) {
        await s.size([1280, 800]);
        try {
            const root = await this.create(s);
            await this.write(s, root);
        } finally {
            const made = (await s.app.invoke("list_repos")).find((one) => one.name === "Garden");
            if (made) await s.app.invoke("remove_repo", { repo_id: made.id });
            delete s.repos.Garden;
            await s.reload();
            await s.size(null);
        }
    }

    async create(s) {
        const main = s.page.getByRole("main");
        const button = (name) =>
            main.getByRole("button", { name, exact: true }).locator("visible=true");
        const field = (name) => main.getByRole("textbox", { name, exact: true });

        await main.getByRole("heading", { name: "Start your notebook" }).waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("start-c1");
        await this.unnamed(s);
        await button("Start a notebook").click();

        await field("Name").fill("Garden");
        await button("Plant").click();
        await main.getByRole("radio", { name: "Green", exact: true }).check({ force: true });
        await s.until("the folder of the name", async () =>
            (await field("Folder on this PC").inputValue()).endsWith("Garden"),
        );
        await main.getByText("Git writes them into the history of this notebook.").waitFor();
        await s.page.waitForTimeout(300);
        await s.shot("start-c2");
        await field("Your name").fill("Made Up");
        await field("Your email address").fill("made-up@example.invalid");
        await button("Create").click();

        const repo = await s.until("the new notebook", async () =>
            (await s.app.invoke("list_repos")).find((one) => one.name === "Garden"),
        );
        s.repos.Garden = repo;
        const documents = path.join(Paths.data, "Documents");
        s.check(
            path.relative(documents, repo.root) === "Garden",
            `the notebook is in ${repo.root}, not in the test folder for documents`,
        );
        return repo.root;
    }

    async write(s, root) {
        await s.titled("Untitled");
        await s.editor().waitFor();
        const foot = s.sidebar().getByRole("status");
        await s.until("the foot of a notebook on this device", async () =>
            (await foot.innerText()).includes("Only on this device"),
        );
        await foot.getByRole("button", { name: "Set up sync", exact: true }).waitFor();
        await s.page.waitForTimeout(300);
        await s.shot("start-c3");

        await s.editor().click();
        await s.page.keyboard.type(StartFlow.LINE);
        await s.until("the line in the file", () =>
            s.read("Garden", "Untitled.md")?.includes(StartFlow.LINE),
        );
        // Leaving the note keeps a version.
        await s.page.keyboard.press("Control+w");
        await s.until(
            "a version with the line",
            () => this.git(root, "show", "HEAD:Untitled.md").stdout.includes(StartFlow.LINE),
            20000,
        );

        await s.useRepo("Garden");
        await s.menu(await s.row("Untitled.md"), "History");
        const rows = s.page
            .getByRole("list", { name: "Versions" })
            .locator("visible=true")
            .getByRole("button");
        await s.until("the version in History", async () => (await rows.count()) > 0);
        await s.until("the line in History", async () =>
            (await s.page.locator(".screen:not([hidden])").innerText()).includes(StartFlow.LINE),
        );
        await s.shot("start-history");
    }
}
