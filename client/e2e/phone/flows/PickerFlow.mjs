import { Finger } from "./Finger.mjs";

// Puts a link and a page into a note with the picker, by touch.
export class PickerFlow {
    name = "picker";

    static NOTE = "Plants/Beds/Water plan.md";
    static TEXT =
        "# Water plan\n\nThe wall holds the heat until midnight.\n\nThe low herbs want less. See ";
    static FILES = {
        "Plants/Beds/Thyme.md": "# Thyme\n\nLikes a dry place.\n",
        "Plants/Beds/Thyme from seed.md": "# Thyme from seed\n\nSow it in March.\n",
        "Plants/Beds/Herb corner.md": "# Herb corner\n\nCut the thyme back after it flowers.\n",
        "Seasons/Dry summer.md": "# Dry summer\n\nThe thyme held, the other beds did not.\n",
        "Tools/Rain barrel.md": "# Rain barrel\n\nHolds two hundred litres.\n",
        "Plants/Beds/Bed map.html": PickerFlow.page("Bed map", "#29382f", "Mint corner"),
        "Seasons/Rain chart.html": PickerFlow.page("Rain chart", "#27577a", "Barrel level"),
        "Seasons/Seed catalogue.pdf": "%PDF-1.4\n%%EOF\n",
    };

    static page(title, color, words) {
        return `<!doctype html><title>${title}</title>
<body style="margin:0;background:${color};color:#eee;font:64px sans-serif"><h1 style="margin:48px">${words}</h1>`;
    }

    async run(w) {
        w.server.write(PickerFlow.NOTE, PickerFlow.TEXT);
        for (const [name, text] of Object.entries(PickerFlow.FILES)) w.server.write(name, text);
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.synced();
        const finger = new Finger(w, page);
        await this.search(w, page);
        await page.invoke("open_document", { repo_id: w.repo.id, path: PickerFlow.NOTE });
        await this.open(w, page);
        await page.until("the note", () => finger.words("herbs"));

        await this.link(w, page, finger);
        await this.artifact(w, page, finger);
        await this.nothing(w, page, finger);
        await this.brackets(w, page, finger);
        w.sound();
    }

    // The folders of the note are closed at the start.
    async open(w, page) {
        for (const name of ["Plants", "Beds"]) {
            await page.until(`the folder ${name}`, () =>
                page.evaluate((wanted) => {
                    const row = [...document.querySelectorAll("section.files [data-path]")].find(
                        (one) => one.checkVisibility() && one.dataset.path.endsWith(wanted),
                    );
                    if (row) {
                        if (row.getAttribute("aria-expanded") !== "true") row.click();
                        return true;
                    }
                    const first = document.querySelector("section.files [data-notebook]");
                    if (first?.getAttribute("aria-expanded") === "false") first.click();
                    return false;
                }, name),
            );
        }
        await w.file("Water plan");
    }

    // The search page finds words of a page and of names in any order.
    async search(w, page) {
        const asked = async (query) => {
            const from = Date.now();
            const answer = await page.invoke("search", {
                request: {
                    query,
                    repo_ids: [w.repo.id],
                    folder: null,
                    kinds: [],
                    fields: [],
                    from_path: null,
                    limit: 50,
                },
            });
            return { paths: answer.hits.map((hit) => hit.path), ms: Date.now() - from };
        };
        const names = await asked("beds thyme");
        w.check(names.paths[0] === "Plants/Beds/Thyme.md", `first: ${names.paths}`);
        const inside = await asked("mint corner");
        w.check(inside.paths.join() === "Plants/Beds/Bed map.html", `in a page: ${inside.paths}`);
        w.say(`"beds thyme" and the words of a page are found (${names.ms} and ${inside.ms} ms)`);
    }

    async link(w, page, finger) {
        const box = await finger.words("less");
        await finger.tapAt(box.right + 60, (box.top + box.bottom) / 2);
        await w.until("the keyboard", () => finger.keyboard());
        await page.until("the tools", () => finger.control("Artifact"));
        await w.sleep(800);
        w.picture("picker-tools");
        await finger.tap("Link");
        await this.listed(page, "Rain barrel");
        await w.sleep(1000);
        w.check(finger.keyboard(), "the picker has no keyboard");
        w.picture("picker-recent");

        await page.send("Input.insertText", { text: "beds thyme" });
        await this.listed(page, "Herb corner");
        await w.sleep(800);
        const rows = await this.rows(page);
        w.check(rows[0].startsWith("Thyme\n"), `the rows: ${JSON.stringify(rows)}`);
        w.picture("picker-words");

        w.phone.back();
        // The first way back can close only the keyboard.
        await w.sleep(1000);
        if (await this.shown(page)) w.phone.back();
        await page.until("the note again", async () => !(await this.shown(page)));
        await this.saved(w, page, (text) => text === PickerFlow.TEXT, "Back changed nothing");
        await w.sleep(1500);
        w.picture("picker-back");
        w.say(`after Back the keyboard is ${finger.keyboard() ? "open" : "closed"}`);

        await this.focus(w, page, finger);
        await finger.tap("Link");
        await this.listed(page, "Rain barrel");
        await page.send("Input.insertText", { text: "beds thyme" });
        await page.until("the first hit", async () =>
            (await this.rows(page))[0]?.startsWith("Thyme\n"),
        );
        await this.take(w, page, finger, "Thyme");
        await this.saved(w, page, (text) => /See \[\[[^\]]*Thyme\]\]$/.test(text), "a link");
        await w.sleep(1000);
        w.picture("picker-linked");
        w.say("a tap on the first hit adds a link at the cursor");
    }

    async artifact(w, page, finger) {
        await this.focus(w, page, finger);
        await finger.tap("Artifact");
        await this.listed(page, "Bed map");
        await page
            .until("the pictures", () =>
                page.evaluate(() => {
                    const all = [...document.querySelectorAll(".picker-page .thumb img")];
                    return all.length >= 2 && all.every((one) => one.complete && one.naturalWidth);
                }),
            )
            .catch(() => w.say("not all rows have a picture after 30 s"));
        await w.sleep(800);
        w.picture("picker-artifacts");
        await this.take(w, page, finger, "Bed map");
        await this.saved(
            w,
            page,
            (text) => /\[\[[^\]]*Thyme\]\]\n+!\[\[[^\]]*Bed map[^\]]*\]\]\n/.test(text),
            "a page on its own line",
        );
        await page.until("the page in the note", () =>
            page.evaluate(() =>
                [...document.querySelectorAll("iframe")].some((one) => one.checkVisibility()),
            ),
        );
        await w.sleep(2500);
        w.picture("picker-in-note");
        w.say("a tap on a page shows it in the note, below the line");
    }

    async nothing(w, page, finger) {
        await finger.tap("Link");
        await this.listed(page, "Rain barrel");
        await finger.tap("All");
        await page.send("Input.insertText", { text: "beds saffron" });
        await page.until("nothing found", async () =>
            (await page.text()).includes('Nothing found for "beds saffron"'),
        );
        await w.sleep(800);
        w.picture("picker-nothing");
        await finger.tap('New note "beds saffron", in Plants / Beds');
        await page.until("the new note", () =>
            page
                .invoke("open_document", {
                    repo_id: w.repo.id,
                    path: "Plants/Beds/beds saffron.md",
                })
                .then(() => true)
                .catch(() => false),
        );
        await this.saved(w, page, (text) => text.includes("[[beds saffron]]"), "the new link");
        w.say("the new note is in the folder of the note, with a link to it");
    }

    // Two typed brackets open the picker. Back leaves them, and typing goes on.
    async brackets(w, page, finger) {
        await w.until("the keyboard", () => finger.keyboard());
        const before = await this.text(w, page);
        w.phone.shell("input", "text", "%sAnd%s[[");
        await this.listed(page, "Rain barrel");
        await w.sleep(1000);
        w.check(finger.keyboard(), "the picker of [[ has no keyboard");
        w.picture("picker-brackets");
        await page.send("Input.insertText", { text: "rain barrel" });
        await page.until("the first hit", async () =>
            (await this.rows(page))[0]?.startsWith("Rain barrel\n"),
        );
        await this.take(w, page, finger, "Rain barrel");
        const one = (text) => /And \[\[[^[\]]*Rain barrel\]\](?!\])/.test(text);
        await this.saved(w, page, one, "one link in the place of the brackets");

        await w.until("the keyboard", () => finger.keyboard());
        w.phone.shell("input", "text", "%sor%s[[");
        await this.listed(page, "Rain barrel");
        await w.sleep(800);
        w.phone.back();
        await w.sleep(1000);
        if (await this.shown(page)) w.phone.back();
        await page.until("the note again", async () => !(await this.shown(page)));
        await this.focusEnd(w, finger);
        w.phone.shell("input", "text", "mint");
        await this.saved(w, page, (text) => text.includes("or [[mint"), "typing after Back");
        w.check(!(await this.shown(page)), "the picker came back for the same brackets");
        w.picture("picker-brackets-left");
        w.check((await this.text(w, page)).startsWith(before.slice(0, 40)), "other text changed");
        w.say("[[ opens the picker; a choice takes its place; Back leaves it as typed");
    }

    // The keyboard can have gone with Back.
    async focusEnd(w, finger) {
        if (finger.keyboard()) return;
        const box = await finger.words("or [[");
        await finger.tapAt(box.right + 30, (box.top + box.bottom) / 2);
        await w.until("the keyboard", () => finger.keyboard());
    }

    async text(w, page) {
        const args = { repo_id: w.repo.id, path: PickerFlow.NOTE };
        return (await page.invoke("open_document", args)).text;
    }

    async focus(w, page, finger) {
        if (!finger.keyboard()) {
            const box = await page.until("the text", () => finger.words("less"));
            await finger.tapAt(box.right + 60, (box.top + box.bottom) / 2);
            await w.until("the keyboard", () => finger.keyboard());
        }
        await page.until("the tools", () => finger.control("Artifact"));
        await w.sleep(500);
    }

    shown(page) {
        return page.evaluate(() => !!document.querySelector(".picker-page"));
    }

    rows(page) {
        return page.evaluate(() =>
            [...document.querySelectorAll(".picker-page [role=option]")].map((one) =>
                one.innerText.replace(/\n+/g, "\n").trim().concat("\n"),
            ),
        );
    }

    listed(page, title) {
        return page.until(`in the picker: ${title}`, async () =>
            (await this.rows(page)).some((row) => row.startsWith(`${title}\n`)),
        );
    }

    async take(w, page, finger, title) {
        await w.sleep(500);
        const box = await page.evaluate((wanted) => {
            const row = [...document.querySelectorAll(".picker-page [role=option]")].find(
                (one) => one.querySelector(".title").innerText.trim() === wanted,
            );
            const { left, right, top, bottom } = row.getBoundingClientRect();
            return { left, right, top, bottom };
        }, title);
        await finger.tapAt((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    }

    async saved(w, page, holds, what) {
        let last = "";
        await page
            .until(what, async () => {
                const args = { repo_id: w.repo.id, path: PickerFlow.NOTE };
                last = (await page.invoke("open_document", args)).text;
                return holds(last);
            })
            .catch((e) => {
                throw new Error(`${e.message}: ${JSON.stringify(last)}`);
            });
    }
}
