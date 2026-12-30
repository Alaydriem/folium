import { Finger } from "./Finger.mjs";
import { MoveFlow } from "./MoveFlow.mjs";

// A link from another app on the phone, as Android gives it to Folium.
export class FoliumLinkFlow {
    name = "links from other apps";

    static NOTE = "folium://notebook/Garden/f/Beds/Tomatoes.md";
    static OTHER = "folium://notebook/Garden/f/Beds/Water%20plan";
    // FLAG_ACTIVITY_NEW_TASK and FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY.
    static RECENT = "0x10100000";

    async run(w) {
        w.server.write("Beds/Tomatoes.md", "# Tomatoes\n\nMade up.\n");
        w.server.write("Beds/Water plan.md", "# Water plan\n\nMint on Monday.\n");
        let page = await w.phone.page();
        const all = await page.invoke("list_repos");
        const { settings } = all.find((one) => one.id === w.repo.id);
        await page.invoke("update_repo", { repo_id: w.repo.id, name: "Garden", settings });
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.synced();

        // Android gives an old link again to a start from the list of recent apps.
        page = await this.startWith(w, FoliumLinkFlow.OTHER, "-f", FoliumLinkFlow.RECENT);
        await w.sleep(2000);
        w.check(!(await page.text()).includes("Mint on Monday."), "an old link opened again");
        w.say("a start from the recent apps opens no old link");

        page = await this.startWith(w, FoliumLinkFlow.NOTE);
        await this.shown(page, "Made up.");
        w.picture("link-opened");
        w.say("a link starts Folium and opens the note");

        const finger = new Finger(w, page);
        await finger.tap("Back");
        await w.sleep(800);
        await page.press("Files");
        this.press(w, FoliumLinkFlow.OTHER);
        await this.shown(page, "Mint on Monday.");
        w.phone.back();
        await page.until("the list of files", () =>
            page.evaluate(() => {
                const list = document.querySelector("section.files");
                return !!list?.checkVisibility() && !list.closest("[inert]");
            }),
        );
        w.say("a link in an open Folium opens the note, and Back returns to the files");

        await this.copied(w, page, finger);

        await this.endedWindow(w);
        page = await w.phone.page();

        this.press(w, "folium://notebook/Garden/f/Beds/Gone.md");
        await this.said(page, "Gone.md is not in Garden.");
        w.picture("link-no-file");
        this.press(w, "folium://notebook/Kitchen/f/Soup.md");
        await this.said(page, "This device has no notebook with the name Kitchen.");
        w.say("a file or a notebook that is not there: a message");
        await this.several(w, page);
        w.sound();
    }

    // The line in the menu of a file, under a held finger.
    async copied(w, page, finger) {
        const list = new MoveFlow();
        await list.open(w, page, finger);
        const at = list.middle(await list.row(page, finger, "Tomatoes"));
        await finger.drag(at, at, 900);
        // The sheet still moves up when its words are there.
        let last = "";
        await page.until("the menu at rest", async () => {
            const box = JSON.stringify(await finger.control("Copy link for other apps"));
            const same = box !== "null" && box === last;
            last = box;
            return same;
        });
        w.picture("link-menu");
        await page.evaluate(() => {
            navigator.clipboard.writeText = async (text) => void (window.copiedLink = text);
        });
        await finger.tap("Copy link for other apps");
        await this.said(page, "Link copied");
        const link = await page.evaluate(() => window.copiedLink);
        w.check(link === FoliumLinkFlow.NOTE, `copied: ${link}`);
        w.say("the menu copies the link that opens the note");
    }

    async several(w, page) {
        const { id } = await page.invoke("add_repo", { request: { kind: "New", root: null } });
        await page.invoke("create_folder", { repo_id: id, folder: null, name: "Beds" });
        await page.invoke("create_note", { repo_id: id, folder: "Beds", name: "Water plan" });
        const { settings } = (await page.invoke("list_repos")).find((one) => one.id === id);
        await page.invoke("update_repo", { repo_id: id, name: "Garden", settings });
        // The message of the link before goes first.
        await page.until("no message", () =>
            page.evaluate(() => !document.querySelector(".folium-toast.is-on")),
        );
        this.press(w, FoliumLinkFlow.OTHER);
        await this.said(page, "Which Garden?");
        await w.sleep(600);
        w.picture("link-which");
        w.phone.back();
        await page.until("no question", async () => {
            return !(await page.text()).includes("Which Garden?");
        });
        w.check(!(await page.text()).includes("Mint on Monday."), "Back opened a note");
        w.say("two notebooks of one name: a question, and Back opens nothing");
    }

    // Android can end the window of an app that is not in sight, and keep its process.
    async endedWindow(w) {
        const pid = w.phone.pid();
        const keep = (on) =>
            w.phone.shell("settings", "put", "global", "always_finish_activities", on ? "0" : "1");
        keep(false);
        try {
            w.phone.leavePage();
            w.phone.home();
            await w.sleep(3000);
            this.press(w, FoliumLinkFlow.NOTE);
            await w.sleep(3000);
            await this.shown(await w.phone.page(), "Made up.");
            w.check(w.phone.pid() === pid, "the process of Folium ended too");
            w.say("a link opens its note after Android ended the window");
        } finally {
            keep(true);
        }
    }

    async startWith(w, link, ...more) {
        w.phone.leavePage();
        w.phone.shell("am", "force-stop", w.phone.package);
        this.press(w, link, ...more);
        await w.sleep(3000);
        return w.phone.page();
    }

    press(w, link, ...more) {
        // The shell of the phone reads the line again, so the link stands in quotes.
        const view = [
            "-a",
            "android.intent.action.VIEW",
            "-c",
            "android.intent.category.BROWSABLE",
        ];
        w.phone.shell("am", "start", "-W", ...view, "-d", `'${link}'`, ...more);
    }

    said(page, words) {
        return page.until(words, async () => (await page.text()).includes(words));
    }

    shown(page, words) {
        return page.until(`the note with "${words}"`, () =>
            page.evaluate(
                (wanted) =>
                    [...document.querySelectorAll(".cm-content")].some(
                        (one) => one.checkVisibility() && one.innerText.includes(wanted),
                    ),
                words,
            ),
        );
    }
}
