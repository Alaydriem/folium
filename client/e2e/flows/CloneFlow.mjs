import fs from "node:fs";
import { SlowGitServer } from "../lib/SlowGitServer.mjs";

export class CloneFlow {
    name = "clone with progress, cancel and a second try";

    static SIZES = { desktop: [1280, 800], phone: [390, 844] };

    async form(s) {
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        await s.page.getByRole("button", { name: "Clone a notebook" }).first().click();
    }

    async pictures(s, name) {
        for (const [size, wide] of Object.entries(CloneFlow.SIZES)) {
            await s.size(wide);
            await s.page.waitForTimeout(400);
            await s.shot(`clone-${name}-${size}`);
        }
        await s.size(null);
        await s.page.waitForTimeout(300);
    }

    async run(s) {
        const server = new SlowGitServer(s.folder("orchard-server"));
        await server.start();
        try {
            await s.app.invoke("set_app_settings", {
                settings: {
                    ...(await s.app.invoke("get_app_settings")),
                    author_name: "E2E",
                    author_email: "e2e@example.invalid",
                    // The settings page behind the form shows it in the pictures.
                    device_name: "E2E PC",
                },
            });
            await this.watch(s, server);
            await s.leaveServer("orchard");
        } finally {
            await server.stop();
        }
    }

    async watch(s, server) {
        const { page } = s;
        const root = s.folder("orchard");
        const button = (name) =>
            page.getByRole("button", { name, exact: true }).locator("visible=true");
        // The settings behind the form have a field of the same name.
        const address = page
            .getByRole("dialog")
            .getByRole("textbox", { name: "Address", exact: true });
        const bar = page.getByRole("progressbar").locator("visible=true");
        const value = async () => Number(await bar.first().getAttribute("aria-valuenow"));

        server.refusing = true;
        await this.form(s);
        await address.fill(server.url);
        await page.getByRole("textbox", { name: "Folder" }).fill(root);
        await this.pictures(s, "form");
        await button("Clone").click();
        await page.getByRole("alert").locator("visible=true").first().waitFor();
        s.check((await address.inputValue()) === server.url, "the address is gone after a failure");
        await this.pictures(s, "failed");

        server.refusing = false;
        server.rate = 120_000;
        await button("Try again").click();
        await s.until("numbers", async () => (await bar.count()) > 0 && (await value()) > 0);
        const first = await value();
        await s.until("higher numbers", async () => (await value()) > first);
        await this.pictures(s, "running");

        await button("Close").click();
        const row = page.getByRole("main").getByRole("button", { name: /orchard.*Receiving/ });
        await row.waitFor();
        await this.pictures(s, "row");
        await row.click();
        await button("Cancel").first().click();
        await s.until("the form again", async () => (await address.count()) > 0);
        s.check((await address.inputValue()) === server.url, "the address is gone after a cancel");
        await s.until("no folder", () => !fs.existsSync(root));

        server.rate = 0;
        await page
            .getByRole("button", { name: /^(Clone|Try again)$/ })
            .last()
            .click();
        const repo = await s.until("the clone", async () =>
            (await s.app.invoke("list_repos")).find((one) => one.name === "orchard"),
        );
        s.repos.orchard = repo;
        s.check(repo.settings.sync_on, "sync is off after a clone");
        s.check(fs.existsSync(`${root}/Trees/Tree 7.md`), "a note is missing");

        // Nobody presses anything: the change goes to the server by itself.
        s.write("orchard", "Trees/Plum.md", "# Plum\n");
        await s.until("the new note on the server", () => server.text("Trees/Plum.md"), 60000);
    }
}
