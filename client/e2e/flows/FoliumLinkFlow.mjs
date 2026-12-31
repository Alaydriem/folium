import { spawn, spawnSync } from "node:child_process";
import { Paths } from "../lib/Paths.mjs";
import { BackgroundFlow } from "./BackgroundFlow.mjs";

// A link from another program, which Windows gives to a new start of Folium as its argument.
export class FoliumLinkFlow {
    name = "links from other apps";
    // It makes notebooks of its own, so that two of them can have one name.
    bare = true;

    static NOTE = "folium://notebook/Garden/f/Beds/Tomatoes.md";
    static MAP = "folium://notebook/Garden/a/Plans/Pond%20map%20(new).html";
    static KEY = "HKCU\\Software\\Classes\\folium";

    async run(s) {
        this.windows = new BackgroundFlow(null);
        const before = this.registered();
        const added = [];
        try {
            await this.gardens(s, added);
            await this.closed(s);
            await this.open(s);
            await this.hidden(s);
            await this.nothing(s);
            await this.several(s);
            await this.copied(s);
            s.check(this.registered() === before, "a test program wrote itself into the system");
            s.note("the test program wrote nothing into the system");
        } finally {
            for (const id of added) await s.app.invoke("remove_repo", { repo_id: id });
            await s.reload().catch(() => {});
        }
    }

    // What the system holds about the links now, as text.
    registered() {
        const args = ["query", FoliumLinkFlow.KEY, "/s"];
        const asked = spawnSync("reg", args, { encoding: "utf8" });
        return asked.status === 0 ? asked.stdout : "";
    }

    async gardens(s, added) {
        const make = (key, folder) => {
            const root = s.folder(folder);
            s.repos[key] = { root };
            s.write(key, "Beds/Water plan.md", "# Water plan\n\nMint on Monday.\n");
            const git = spawnSync("git", ["init", "--initial-branch=main", root]);
            s.check(git.status === 0, "no git repo for the notebook");
            return root;
        };
        const first = make("first", "links/one/Garden");
        s.write("first", "Beds/Tomatoes.md", "# Tomatoes\n\nMade up.\n");
        s.write(
            "first",
            "Plans/Pond map (new).html",
            "<!doctype html><title>Pond</title><h1>Pond</h1>",
        );
        const second = make("second", "links/two/Garden");
        added.push((await s.addRepo(first)).id);
        added.push((await s.addRepo(second)).id);
    }

    // A second start, as Windows does it. It gives its link to the first one and ends.
    async press(s, link) {
        const child = spawn(Paths.exe, [link], { stdio: "ignore" });
        await s.until("the end of the second start", () => child.exitCode !== null, 15000);
    }

    async closed(s) {
        await s.page.waitForTimeout(1200);
        await s.stop();
        await s.start([FoliumLinkFlow.NOTE]);
        await s.titled("Tomatoes");
        s.note("a link starts Folium and opens the note");
        // Another file is chosen, and a link that opened again would choose the first one.
        const map = () => this.mapShown(s);
        await this.press(s, FoliumLinkFlow.MAP);
        await s.until("the page", map);
        await s.page.waitForTimeout(1200);
        await s.reload();
        await s.until("the page after a reload", map);
        await s.page.waitForTimeout(1000);
        s.check(await map(), "the link opened a second time");
    }

    // By its tab, because the page itself is in a frame.
    async mapShown(s) {
        const chosen = s.page.locator('[role="tab"][aria-selected="true"]');
        return (await chosen.count()) === 1 && (await chosen.innerText()).includes("Pond map");
    }

    tabsOf(s, name) {
        return s.tabs().filter({ hasText: name }).count();
    }

    async open(s) {
        await this.press(s, FoliumLinkFlow.MAP);
        await s.until("the page", () => this.mapShown(s));
        await this.press(s, FoliumLinkFlow.NOTE);
        await s.titled("Tomatoes");
        s.check((await this.tabsOf(s, "Tomatoes")) === 1, "an open note got a second tab");
        s.note("a link to an open note shows its tab");
    }

    async hidden(s) {
        await this.press(s, FoliumLinkFlow.MAP);
        this.windows.window(s, "close");
        // Only the first close says it, and an earlier flow of the same run can have had it.
        const told = s.page.getByText("Folium stays open in the background", { exact: true });
        const unread = await told.waitFor({ timeout: 3000 }).then(
            () => true,
            () => false,
        );
        if (unread) await s.answer("Close the window");
        await this.windows.look(s, "a hidden window", (now) => !now.visible);
        await this.press(s, FoliumLinkFlow.NOTE);
        await this.windows.look(s, "the window after a link", (now) => now.visible);
        await s.titled("Tomatoes");
        s.note("a link brings a hidden window back");
    }

    async nothing(s) {
        await this.press(s, "folium://notebook/Garden/f/Beds/Gone.md");
        await s.page.getByText("Gone.md is not in Garden.").waitFor();
        await s.shot("link-no-file");
        await this.press(s, "folium://notebook/Garden/f/%2e%2e/%2e%2e/secret.md");
        // The dots are taken out on the way, so no notebook is left in the link.
        await s.page.getByText("Folium cannot read this link.").waitFor();
        await this.press(s, "folium://notebook/Kitchen/f/Soup.md");
        await s.page.getByText("This device has no notebook with the name Kitchen.").waitFor();
        s.note("a file or a notebook that is not there: a message");
    }

    async several(s) {
        const link = "folium://notebook/Garden/f/Beds/Water%20plan";
        await this.press(s, link);
        await s.dialog().getByText("Which Garden?").waitFor();
        await s.page.waitForTimeout(500);
        await s.shot("link-which");
        await s.page.keyboard.press("Escape");
        s.check((await this.tabsOf(s, "Water plan")) === 0, "a closed question opened a note");
        await this.press(s, link);
        await s.dialog().getByText("Which Garden?").waitFor();
        await s
            .dialog()
            .getByRole("button", { name: /^Garden/ })
            .first()
            .click();
        await s.titled("Water plan");
        s.note("two notebooks of one name: a question, and the row opens the note");
    }

    async copied(s) {
        // The system clipboard belongs to the person at this PC, so the page keeps the text.
        await s.page.evaluate(() => {
            navigator.clipboard.writeText = async (text) => void (window.copiedLink = text);
        });
        // A link opens no folder in the list. Both notebooks have one name, so all of them open.
        for (const kind of ["[data-notebook]", '[data-path="Beds"]']) {
            const closed = s.sidebar().locator(`${kind}[aria-expanded="false"]`);
            await s.until(`open: ${kind}`, async () => {
                if ((await closed.count()) === 0) return true;
                await closed.first().click();
                return false;
            });
        }
        const row = s.sidebar().locator('[data-path="Beds/Tomatoes.md"]').first();
        await row.click({ button: "right" });
        const line = s.page.getByRole("menuitem", { name: "Copy link for other apps" });
        await line.waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("link-menu");
        await line.click();
        await s.page.getByText("Link copied").waitFor();
        const link = await s.page.evaluate(() => window.copiedLink);
        s.check(link === FoliumLinkFlow.NOTE, `copied: ${link}`);
        s.note("the menu copies the link that opens the note");
    }
}
