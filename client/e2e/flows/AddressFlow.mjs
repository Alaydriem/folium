import { spawnSync } from "node:child_process";
import path from "node:path";
import { SlowGitServer } from "../lib/SlowGitServer.mjs";

export class AddressFlow {
    name = "a new address for a notebook and its first sync";

    async run(s) {
        const server = new SlowGitServer(s.folder("beds-server"));
        await server.start();
        try {
            await this.save(s, server);
            await s.leaveServer("beds");
        } finally {
            await server.stop();
        }
    }

    async save(s, server) {
        const { page } = s;
        // Two empty repositories on the same server: the one it has, and the one it moves to.
        const empty = (name) => {
            const bare = path.join(server.folder, name);
            server.git(server.folder, "init", "-q", "--bare", "--initial-branch=main", bare);
            server.git(bare, "config", "http.receivepack", "true");
            return bare;
        };
        empty("beds.git");
        const bare = empty("moved.git");
        const url = server.url.replace("orchard.git", "moved.git");

        await s.app.invoke("set_app_settings", {
            settings: {
                ...(await s.app.invoke("get_app_settings")),
                author_name: "E2E",
                author_email: "e2e@example.invalid",
            },
        });
        const repo = await s.app.invoke("add_repo", {
            request: { kind: "New", root: s.folder("beds") },
        });
        s.repos.beds = repo;
        // The page changes an address. A first one is the work of "Set up sync".
        await s.app.invoke("set_repo_address", {
            repo_id: repo.id,
            address: server.url.replace("orchard.git", "beds.git"),
        });
        await s.reload();
        s.write("beds", "Beans.md", "# Beans\n");

        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        await page.getByRole("main").getByRole("button", { name: /^beds/ }).first().click();
        await page.getByRole("textbox", { name: "Address", exact: true }).fill(url);
        await page.getByRole("button", { name: "Save address", exact: true }).click();

        const saved = await s.until("sync on", async () => {
            const found = (await s.app.invoke("list_repos")).find((one) => one.id === repo.id);
            return found.settings.sync_on && found;
        });
        // Nobody presses anything: the first sync follows the save.
        await s.until(
            "the note on the server",
            () => {
                const args = ["--git-dir", bare, "show", `${saved.settings.sync_branch}:Beans.md`];
                return spawnSync("git", args, { encoding: "utf8" }).stdout === "# Beans\n";
            },
            60000,
        );
        await s.shot("address-saved");
        await s.size([390, 844]);
        await page.waitForTimeout(400);
        await page.getByRole("textbox", { name: "Address", exact: true }).scrollIntoViewIfNeeded();
        await s.shot("address-saved-phone");
        await s.size(null);
    }
}
