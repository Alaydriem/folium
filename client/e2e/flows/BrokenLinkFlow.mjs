import { spawnSync } from "node:child_process";

// A link, a page and a picture that are gone show their text. Those that are there are drawn.
export class BrokenLinkFlow {
    name = "links to what is gone";
    // It makes a notebook of its own, so that the list holds no sample.
    bare = true;

    static NOTE = "Beds/Water plan.md";
    static GONE = ["[[Old plan]]", "![[Old map.html]]", "![Old gate](old-gate.png)"];
    static TEXT = [
        "# Water plan",
        "",
        "Gone:",
        "",
        "[[Old plan]]",
        "",
        "![[Old map.html]]",
        "",
        "![Old gate](old-gate.png)",
        "",
        "There:",
        "",
        "[[North bed]]",
        "",
        "![[Bed map.html]]",
        "",
        "![Gate](gate.svg)",
        "",
    ].join("\n");

    static GATE =
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120">' +
        '<rect width="320" height="120" fill="#5b7f5b"/>' +
        '<path d="M60 20v80M110 20v80M160 20v80M210 20v80M260 20v80M40 45h240M40 80h240" ' +
        'stroke="#e8e2d0" stroke-width="10"/></svg>';

    static page(title) {
        return `<!doctype html><title>${title}</title><body style="background:#e8e2d0"><h1>${title}</h1>`;
    }

    async run(s) {
        let id = null;
        try {
            const root = s.folder("broken/Garden");
            s.repos.Garden = { root };
            s.write("Garden", BrokenLinkFlow.NOTE, BrokenLinkFlow.TEXT);
            s.write("Garden", "Beds/North bed.md", "# North bed\n\nMade up.\n");
            s.write("Garden", "Beds/Bed map.html", BrokenLinkFlow.page("Bed map"));
            s.write("Garden", "Beds/gate.svg", BrokenLinkFlow.GATE);
            const git = spawnSync("git", ["init", "--initial-branch=main", root]);
            s.check(git.status === 0, "no git repo for the notebook");
            id = (await s.addRepo(root)).id;
            await s.size([1440, 1400]);
            await s.openNote("Garden", BrokenLinkFlow.NOTE);
            await this.gone(s);
            await this.back(s);
        } finally {
            await s.size(null).catch(() => {});
            if (id) await s.app.invoke("remove_repo", { repo_id: id }).catch(() => {});
            await s.reload().catch(() => {});
        }
    }

    // The lines of the note that hold exactly this text.
    line(s, text) {
        const exact = new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
        return s.editor().locator(".cm-line").filter({ hasText: exact });
    }

    rooms(s) {
        return s.editor().locator(".cm-embed");
    }

    async gone(s) {
        for (const text of BrokenLinkFlow.GONE) {
            await s.until(`the text ${text}`, async () => (await this.line(s, text).count()) === 1);
        }
        await s.until("the page and the picture that are there", async () => {
            const drawn = await s
                .editor()
                .locator(".cm-image img")
                .evaluate((image) => image.naturalWidth);
            return drawn > 0 && (await s.page.locator(".cm-page:visible").count()) === 1;
        });
        await s.page.waitForTimeout(800);
        s.check((await this.rooms(s).count()) === 2, "a room stands where nothing is");
        s.check((await s.page.getByText("Try again").count()) === 0, "a box for what is gone");
        await s.shot("pc-broken");
        s.note("the three that are gone show their text, the three that are there are drawn");
    }

    async back(s) {
        s.write("Garden", "Beds/Old map.html", BrokenLinkFlow.page("Old map"));
        await s.until("the page that came back", async () => (await this.rooms(s).count()) === 3);
        await s.until(
            "its frame",
            async () => (await s.page.locator(".cm-page:visible").count()) === 2,
        );
        s.check((await this.line(s, "![[Old map.html]]").count()) === 0, "its text stays");
        s.check(
            s.read("Garden", BrokenLinkFlow.NOTE) === BrokenLinkFlow.TEXT,
            "the text of the note changed",
        );
        s.note("the page was added on the disk and is drawn");
    }
}
