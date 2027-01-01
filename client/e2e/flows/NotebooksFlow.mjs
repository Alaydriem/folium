import { spawnSync } from "node:child_process";
import path from "node:path";

// The sidebar with several notebooks, all of them made up.
export class NotebooksFlow {
    name = "notebooks";

    static MORE = [
        ["Recipes", "Red", "book"],
        ["Stories", "Purple", "star"],
        ["Travel", "Yellow", "place"],
        ["Paint", "Sand", "palette"],
        ["Birds", "Mint", "sun"],
        ["Weather", "Blue", "water"],
        ["Clocks", "Orange", "clock"],
        ["Year plan", "Gray", "calendar"],
        ["Seed swap", "Olive", "plant"],
        ["Pond", "Pink", "people"],
    ];

    async add(s, name, dye, icon) {
        s.write(name, "Plan.md", `The plan of ${name}.\n`);
        const root = s.folder(name);
        s.check(spawnSync("git", ["init", "--initial-branch=main", root]).status === 0, "no git");
        await s.addRepo(root);
        await this.look(s, name, dye, icon);
    }

    async look(s, name, dye, icon) {
        const repo = s.repos[name];
        const settings = { ...repo.settings, dye, icon };
        await s.app.invoke("update_repo", { repo_id: repo.id, name, settings });
    }

    block(s, name) {
        return s.sidebar().getByRole("group", { name, exact: true });
    }

    async open(s, name) {
        const row = this.block(s, name).locator("[data-notebook]");
        if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
        await this.block(s, name).getByRole("treeitem").first().waitFor();
    }

    // Pages and a picture in both notebooks, then the list of notebooks of that view.
    async artifacts(s) {
        const page = (title, color) =>
            `<!doctype html><title>${title}</title><body style="background:${color}">` +
            `<h1>${title}</h1></body>\n`;
        const picture = (color) =>
            `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400">` +
            `<rect width="640" height="400" fill="${color}"/></svg>\n`;
        s.write("garden", "Beds/Bed map.html", page("Bed map", "#27332c"));
        s.write("garden", "Seasons/Moon table.html", page("Moon table", "#1d2433"));
        s.write("garden", "Beds/Evening barrel.svg", picture("#c08c70"));
        s.write("Workshop", "Projects/Cut list.html", page("Cut list", "#ece4d4"));
        s.write("Workshop", "Tools/Shop clock.html", page("Shop clock", "#282433"));
        await s.sidebar().getByRole("button", { name: "Artifacts", exact: true }).click();
        const view = s.page.getByRole("button", { name: "All shown", exact: true });
        await view.waitFor();
        await s.page.getByRole("button", { name: /^Cut list, Workshop/ }).waitFor();
        await s.page.getByRole("button", { name: /^Bed map, garden, Beds/ }).waitFor();
        await this.previews(s);
        await view.click();
        await s.page.getByRole("dialog", { name: "Notebooks in this view" }).waitFor();
        await s.shot("artifacts");
        await s.page.keyboard.press("Escape");
        await s.sidebar().getByRole("button", { name: "Files", exact: true }).click();
        await s.titled("North bed");
    }

    // The pictures of the pages are drawn one after another, so each card is waited for until it
    // shows its own picture and not the drawing that stands in.
    async previews(s) {
        const cards = [
            ["Cut list", /^Cut list, Workshop/],
            ["Shop clock", /^Shop clock, Workshop/],
            ["Bed map", /^Bed map, garden, Beds/],
            ["Moon table", /^Moon table, garden/],
        ];
        const end = Date.now() + 60000;
        const without = [];
        for (const [name, label] of cards) {
            const card = s.page.getByRole("button", { name: label });
            const drawn = await card
                .scrollIntoViewIfNeeded()
                .then(() =>
                    card.locator("img").waitFor({ timeout: Math.max(1000, end - Date.now()) }),
                )
                .then(
                    () => true,
                    () => false,
                );
            if (!drawn) without.push(name);
        }
        s.check(!without.length, `no preview: ${without.join(", ")}`);
    }

    // Results of two notebooks, with two others hidden.
    async search(s) {
        s.write("garden", "Beds/Rain barrel.md", "The barrel holds 200 litres.\n");
        s.write("garden", "Seasons/Dry summer.md", "The barrel was empty.\n");
        s.write("Workshop", "Projects/Rain barrel stand.md", "So that the barrel is higher.\n");
        for (const name of ["Recipes", "Stories"]) {
            const button = s.sidebar().getByRole("button", { name: `Hide ${name}`, exact: true });
            await button.click();
        }
        await s.page.waitForTimeout(1000);
        await s.page.keyboard.press("Control+Shift+F");
        const field = s.page.getByPlaceholder("Search notes and artifacts");
        await field.waitFor();
        await field.fill("barrel");
        await s.page.getByText("Recipes and Stories are hidden and were not searched.").waitFor();
        await s.shot("search");
        await s.page.keyboard.press("Escape");
        await field.waitFor({ state: "detached" });
        await s.sidebar().getByRole("button", { name: "Show Recipes", exact: true }).click();
    }

    async graph(s) {
        await s.sidebar().getByRole("button", { name: "Graph", exact: true }).click();
    }

    // The notes of two notebooks, each in its own circle.
    async graphOfTwo(s) {
        await this.graph(s);
        await s.page.getByRole("button", { name: "All notes", exact: true }).click();
        await s.page.getByRole("group", { name: "Folder colors of Workshop" }).waitFor();
        await s.page.waitForTimeout(1500);
        await s.shot("graph-two");
        await s.sidebar().getByRole("button", { name: "Files", exact: true }).click();
        await this.block(s, "garden").locator('[data-path="Beds/North bed.md"]').click();
        await s.titled("North bed");
    }

    // Twelve closed notebooks, then one of them opened.
    async graphOfTwelve(s) {
        await s.sidebar().getByRole("button", { name: "Show Stories", exact: true }).click();
        await this.graph(s);
        await s.page.getByText("Click a notebook to see its notes").waitFor();
        await s.page.waitForTimeout(1000);
        await s.shot("graph-twelve");
        await s.page.locator("button.island", { hasText: "garden" }).click();
        await s.page.getByRole("navigation", { name: "Open another" }).waitFor();
        await s.page.getByRole("button", { name: "All notes", exact: true }).click();
        await s.page.waitForTimeout(1500);
        await s.shot("graph-opened");
    }

    // The sync line says why a hidden notebook does not sync. The picture holds the line only.
    async line(s) {
        const repo = s.repos.Workshop;
        const gone = s.folder("no-server.git");
        const added = spawnSync("git", ["-C", repo.root, "remote", "add", "origin", gone]);
        s.check(added.status === 0, "no remote");
        await s.sidebar().getByRole("button", { name: "Hide Workshop", exact: true }).click();
        const found = (await s.app.invoke("list_repos")).find((one) => one.id === repo.id);
        const settings = { ...found.settings, sync_on: true };
        const change = { repo_id: repo.id, name: "Workshop" };
        await s.app.invoke("update_repo", { ...change, settings });
        await s.app.invoke("sync_now", { repo_id: repo.id });
        const line = s.sidebar().locator(".sync");
        const words = line.getByRole("button", { name: /^Workshop: / });
        await words.waitFor();
        const cut = await words.locator(".text").evaluate((el) => el.scrollWidth > el.clientWidth);
        s.check(!cut, "the text of the sync line is cut");
        await line.screenshot({ path: path.join(s.shots, "line.png") });
        await s.app.invoke("update_repo", { ...change, settings: found.settings });
        await s.sidebar().getByRole("button", { name: "Show Workshop", exact: true }).click();
    }

    async addAll(s, list) {
        for (const [name, dye, icon] of list) {
            s.repos[name] = { root: s.folder(name) };
            await this.add(s, name, dye, icon);
        }
        await s.reload();
    }

    // A computer with no name in git is asked for one, over the sidebar.
    async named(s) {
        const settings = await s.app.invoke("get_app_settings");
        await s.app.invoke("set_app_settings", {
            settings: { ...settings, author_name: "E2E", author_email: "e2e@example.invalid" },
        });
    }

    async run(s) {
        await this.named(s);
        await s.app.invoke("remove_repo", { repo_id: s.repos.shed.id });
        delete s.repos.shed;
        await this.look(s, "garden", "Green", "plant");

        const workshop = s.folder("Workshop");
        s.repos.Workshop = { root: workshop };
        s.write("Workshop", "Projects/Rain barrel stand.md", "Two posts and a shelf.\n");
        s.write("Workshop", "Projects/Seed drawer.md", "Small drawers for seeds.\n");
        s.write("Workshop", "Tools/Saw.md", "Sharp again.\n");
        await this.add(s, "Workshop", "Teal", "tool");
        await s.reload();

        await s.useRepo("garden");
        await s.menu(await s.row("Beds/North bed.md"), "Pin");
        await this.open(s, "Workshop");
        await this.block(s, "Workshop").locator('[data-path="Projects"]').click();
        await this.block(s, "garden").locator('[data-path="Beds/North bed.md"]').click();
        await s.titled("North bed");
        await s.page.waitForTimeout(800);
        await s.shot("two");
        s.write("garden", "Beds/Rain barrel.md", "Water for the [[North bed]].\n");
        const drawer = "Near the [[Rain barrel stand]] and the [[Saw]].\n";
        s.write("Workshop", "Projects/Seed drawer.md", drawer);
        await s.page.waitForTimeout(2000);
        await this.graphOfTwo(s);
        await this.artifacts(s);

        await this.addAll(s, NotebooksFlow.MORE.slice(0, 2));
        await this.search(s);
        // Stories stays hidden.
        await this.addAll(s, NotebooksFlow.MORE.slice(2));
        // Each new notebook was opened when it was added.
        for (const [name] of NotebooksFlow.MORE) {
            const row = this.block(s, name).locator("[data-notebook]");
            if ((await row.getAttribute("aria-expanded")) === "true") await row.click();
        }
        await this.open(s, "garden");
        await this.open(s, "Workshop");
        await s
            .sidebar()
            .locator(".scroller")
            .evaluate((el) => (el.scrollTop = 0));
        s.check((await s.sidebar().locator("[data-notebook]").count()) === 12, "not 12 rows");
        await s.page.waitForTimeout(800);
        await s.shot("twelve");
        await this.graphOfTwelve(s);
        await this.line(s);
        await this.phone(s);
    }

    // The first page of a phone with four notebooks, one of them hidden, and the menu of that one.
    async phone(s) {
        for (const [name] of NotebooksFlow.MORE.slice(2)) {
            await s.app.invoke("remove_repo", { repo_id: s.repos[name].id });
            delete s.repos[name];
        }
        const cut = { repo_id: s.repos.Workshop.id, path: "Projects/Cut list.html", pinned: true };
        await s.app.invoke("look_set_pin", cut);
        await s.reload();
        await s.sidebar().getByRole("button", { name: "Hide Stories", exact: true }).click();
        await s.size([390, 844]);
        const home = s.page.locator("section.files:visible");
        for (let tries = 0; tries < 8 && (await home.count()) === 0; tries++) {
            const back = s.page.getByRole("button", { name: "Back" }).locator("visible=true");
            const files = s.page
                .getByRole("navigation", { name: "Folium" })
                .getByRole("button", { name: "Files" });
            if (await back.count()) await back.first().click();
            else await files.click();
            await s.page.waitForTimeout(300);
        }
        await home.getByText("3 of 4 shown").waitFor();
        // The pins are above the notebooks, and the eye alone says that one is hidden.
        await home.getByRole("group", { name: "Pinned" }).getByText("Cut list").waitFor();
        await home.getByRole("button", { name: "Show Stories", exact: true }).waitFor();
        s.check((await home.getByText("Hidden", { exact: true }).count()) === 0, "a line Hidden");
        await s.page.waitForTimeout(1000);
        await s.shot("home");
        const stories = home.locator("[data-notebook]", { hasText: "Stories" });
        await stories.click({ button: "right" });
        await s.page.getByRole("menuitem", { name: "Show only this one" }).waitFor();
        await s.page.waitForTimeout(500);
        await s.shot("sheet");
        await s.page.keyboard.press("Escape");
        await s.size(null);
    }
}
