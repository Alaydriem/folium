import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SlowGitServer } from "../lib/SlowGitServer.mjs";

// A notebook on this device gets a server: first a token that is refused, then an address with
// other notes, then an empty repository.
export class SetupFlow {
    name = "set up sync of a notebook";

    static TOKEN = "made-up-token";
    static NOTE = "# Pots\n\nTwo by the door.\n";
    // Bytes in one second that the server takes, so that the sending is there to be seen.
    static TAKING = 250_000;

    async run(s) {
        const server = new SlowGitServer(s.folder("setup-server"));
        await server.start();
        // With all notebooks on this device only, the foot of the sidebar offers the setup.
        const others = ["garden", "shed"].filter((name) => s.repos[name]);
        try {
            await s.size([1280, 800]);
            await this.named(s);
            for (const name of others) await s.syncOn(name, true);
            const repo = await this.prepare(s);
            await this.faults(s, server, repo);
            await this.connect(s, server, repo);
        } finally {
            // Removing it takes its token out of the password store too.
            if (s.repos.potting) {
                await s.leaveServer("potting");
                await s.app.invoke("remove_repo", { repo_id: s.repos.potting.id });
                delete s.repos.potting;
            }
            for (const name of others) await s.leaveServer(name);
            await server.stop();
            await s.reload();
            await s.size(null);
        }
    }

    // Git needs a name before a version is kept.
    async named(s) {
        await s.app.invoke("set_app_settings", {
            settings: {
                ...(await s.app.invoke("get_app_settings")),
                author_name: "E2E",
                author_email: "e2e@example.invalid",
            },
        });
    }

    async prepare(s) {
        const root = s.folder("potting");
        const repo = await s.app.invoke("add_repo", { request: { kind: "New", root } });
        s.repos.potting = repo;
        s.write("potting", "Pots.md", SetupFlow.NOTE);
        // Files that git cannot make smaller, so that there is something to send.
        for (let at = 0; at < 16; at++) {
            fs.writeFileSync(path.join(root, `Seeds ${at}.bin`), crypto.randomBytes(125_000));
        }
        await s.reload();
        await s.useRepo("potting");
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        const main = s.page.getByRole("main");
        await main
            .getByRole("button", { name: /^potting/ })
            .first()
            .click();
        await main.getByRole("button", { name: "Set up sync", exact: true }).click();
        return repo;
    }

    page(s) {
        const setup = s.page.locator("div.setup").locator("visible=true");
        return {
            setup,
            address: setup.getByLabel("Address", { exact: true }),
            token: setup.getByLabel("Access token", { exact: true }),
            button: (name) => setup.getByRole("button", { name, exact: true }),
            alert: setup.getByRole("alert"),
        };
    }

    // A fault leaves the notebook with no address, and what was typed stays.
    async unchanged(s, repo, typed) {
        const { address, token } = this.page(s);
        const saved = await s.app.invoke("repo_address", { repo_id: repo.id });
        s.check(!saved, "an address is saved after a fault");
        s.check((await address.inputValue()) === typed, "the address is gone after a fault");
        s.check((await token.inputValue()) === SetupFlow.TOKEN, "the token is gone after a fault");
    }

    async faults(s, server, repo) {
        const { setup, address, token, button, alert } = this.page(s);
        await button("Connect").waitFor();
        await setup.getByText("Make an empty repository at the git server").waitFor();
        const foot = s.sidebar().getByRole("status");
        await foot.getByRole("button", { name: "Set up sync", exact: true }).waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("setup-c5");

        server.refusing = true;
        await address.fill(server.url);
        await token.fill(SetupFlow.TOKEN);
        await button("Connect").click();
        await alert.getByText("The server refused this token.", { exact: true }).waitFor();
        await this.unchanged(s, repo, server.url);
        await s.shot("setup-c8");

        // The repository of the kit holds the notes of another notebook.
        server.refusing = false;
        await button("Try again").click();
        await alert
            .getByText("There are already files at this address.", { exact: true })
            .waitFor();
        await button("Clone it as a second notebook").waitFor();
        await this.unchanged(s, repo, server.url);
        await s.shot("setup-c10");
    }

    async connect(s, server, repo) {
        const bare = path.join(server.folder, "pots.git");
        server.git(server.folder, "init", "-q", "--bare", "--initial-branch=main", bare);
        server.git(bare, "config", "http.receivepack", "true");
        const { setup, address, button } = this.page(s);
        await address.fill(server.url.replace("orchard.git", "pots.git"));
        server.taking = SetupFlow.TAKING;
        await button("Try again").click();
        const bar = setup.getByRole("progressbar");
        await s.until(
            "numbers of the sending",
            async () => Number(await bar.getAttribute("aria-valuenow", { timeout: 200 })) > 0,
            30000,
        );
        await setup.getByText("You can leave this page. It goes on.").waitFor();
        await s.shot("setup-c6");
        server.taking = 0;

        const saved = await s.until(
            "sync on",
            async () => {
                const found = (await s.app.invoke("list_repos")).find((one) => one.id === repo.id);
                return found.settings.sync_on && found.settings.sync_branch && found;
            },
            30000,
        );
        await s.until(
            "the note on the server",
            () => {
                const args = ["--git-dir", bare, "show", `${saved.settings.sync_branch}:Pots.md`];
                const text = spawnSync("git", args, { encoding: "utf8" }).stdout;
                return text.replaceAll("\r\n", "\n") === SetupFlow.NOTE;
            },
            30000,
        );
        // The next sync takes the place of the words of the setup.
        const foot = s.sidebar().getByRole("status");
        await s.until(
            "the foot says that it is synced",
            async () => /In sync|All synced/.test(await foot.innerText()),
            30000,
        );
        await s.shot("setup-c7");
    }
}
