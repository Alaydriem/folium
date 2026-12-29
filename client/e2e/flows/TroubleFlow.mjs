import { spawnSync } from "node:child_process";
import http from "node:http";

export class TroubleFlow {
    name = "a bar for a repo that does not sync";

    // A git server that refuses every token.
    async refuse() {
        const server = http.createServer((_, response) => {
            response.writeHead(401, { "WWW-Authenticate": 'Basic realm="made up"' });
            response.end();
        });
        await new Promise((done) => server.listen(0, "127.0.0.1", done));
        return server;
    }

    git(s, name, ...args) {
        const done = spawnSync("git", ["-C", s.repos[name].root, ...args]);
        s.check(done.status === 0, `git ${args[0]} ${args[1]} in ${name}`);
    }

    async turn(s, name, on) {
        const repo = (await s.app.invoke("list_repos")).find((one) => one.name === name);
        await s.app.invoke("update_repo", {
            repo_id: repo.id,
            name,
            settings: { ...repo.settings, sync_on: on },
        });
    }

    bar(s, text) {
        return s.page.locator(".troubles").getByRole("button").filter({ hasText: text });
    }

    async pictures(s, name) {
        for (const [size, wide] of [
            ["desktop", [1280, 800]],
            ["phone", [390, 844]],
        ]) {
            await s.size(wide);
            await s.page.waitForTimeout(400);
            const [bar, page] = [
                await s.page.locator(".troubles button").boundingBox(),
                await s.page.locator("main.main").boundingBox(),
            ];
            s.check(bar && bar.height >= 44, `the bar is too low at ${wide[0]}`);
            s.check(bar.y + bar.height <= page.y + 0.5, `the bar covers the page at ${wide[0]}`);
            // A scaled screen rounds the width of the window, so the page is the measure.
            const [end, edge] = [bar.x + bar.width, page.x + page.width];
            s.check(end <= edge + 0.5, `the bar ends at ${end}, the page at ${edge}`);
            await s.shot(`trouble-${name}-${size}`);
        }
        await s.size(null);
        await s.page.waitForTimeout(400);
    }

    async run(s) {
        const server = await this.refuse();
        const names = ["garden", "shed"];
        try {
            await s.app.invoke("set_app_settings", {
                settings: {
                    ...(await s.app.invoke("get_app_settings")),
                    author_name: "E2E",
                    author_email: "e2e@example.invalid",
                },
            });
            const url = `http://127.0.0.1:${server.address().port}/made-up.git`;
            for (const name of names) this.git(s, name, "remote", "add", "origin", url);

            await this.turn(s, "garden", true);
            await this.bar(s, /^\s*garden: \d+ changes? not sent/).waitFor({ timeout: 30000 });
            await this.bar(s, "The server refused the token.").waitFor();
            await s.openNote("garden", "Welcome.md");
            await this.pictures(s, "note");

            // The bar of a repo shows over the pages of another one too.
            await s.useRepo("shed");
            await this.bar(s, "garden").click();
            await s.page.getByRole("heading", { name: "Sync failed" }).first().waitFor();

            await this.turn(s, "shed", true);
            await this.bar(s, "2 notebooks are not syncing").waitFor({ timeout: 30000 });
            await this.pictures(s, "two-repos");
        } finally {
            for (const name of names) {
                await this.turn(s, name, false);
                spawnSync("git", ["-C", s.repos[name].root, "remote", "remove", "origin"]);
            }
            server.close();
        }
        await s.until(
            "no bar",
            async () => (await s.page.locator(".troubles button").count()) === 0,
        );
    }
}
