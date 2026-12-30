// Three made-up notebooks on the graph of the phone, and where their names are drawn. A canvas
// has no elements, so the page keeps the names of the last picture.
export class GraphPicture {
    static NOTEBOOKS = {
        Garden: ["Beds/North bed", "Beds/South bed", "Tools/Water/Barrel", "Tools/Rake"],
        Shed: ["Paint/Tin", "Paint/Brush", "Wood/Peg"],
        Orchard: ["Trees/Apple", "Trees/Pear", "Harvest/Jam"],
    };

    constructor(world, page) {
        this.world = world;
        this.page = page;
    }

    async notebooks() {
        const { page, world } = this;
        for (const [name, notes] of Object.entries(GraphPicture.NOTEBOOKS)) {
            const first = name === "Garden";
            const request = { kind: "New", root: null };
            const repo = first ? world.repo : await page.invoke("add_repo", { request });
            const made = new Set();
            for (const note of notes) {
                const parts = note.split("/");
                const title = parts.pop();
                for (const [at, folder] of parts.entries()) {
                    const whole = parts.slice(0, at + 1).join("/");
                    if (made.has(whole)) continue;
                    made.add(whole);
                    await page.invoke("create_folder", {
                        repo_id: repo.id,
                        folder: parts.slice(0, at).join("/") || null,
                        name: folder,
                    });
                }
                await page.invoke("create_note", {
                    repo_id: repo.id,
                    folder: parts.join("/") || null,
                    name: title,
                });
            }
            const all = await page.invoke("list_repos");
            const { settings } = all.find(({ id }) => id === repo.id);
            await page.invoke("update_repo", { repo_id: repo.id, name, settings });
        }
    }

    listen() {
        return this.page.evaluate(() => {
            const proto = CanvasRenderingContext2D.prototype;
            const { fillRect, clearRect, fillText, arc } = proto;
            const fresh = (context, x, y, width) => {
                if (x === 0 && y === 0 && width >= context.canvas.clientWidth) {
                    context.canvas.drawn = [];
                    context.canvas.arcs = [];
                }
            };
            proto.fillRect = function (x, y, width, height) {
                fresh(this, x, y, width);
                return fillRect.call(this, x, y, width, height);
            };
            proto.clearRect = function (x, y, width, height) {
                fresh(this, x, y, width);
                return clearRect.call(this, x, y, width, height);
            };
            proto.arc = function (x, y, r, ...rest) {
                this.canvas.arcs?.push({ x, y, r });
                return arc.call(this, x, y, r, ...rest);
            };
            // The name of a small folder circle is under it. It counts as if it were inside, so
            // that a zoom does not seem to move the circle.
            const under = (context, x, y) =>
                (context.canvas.arcs ?? []).find(
                    (one) =>
                        /^(700|bold) 1[3-9]/.test(context.font) &&
                        Math.abs(one.x - x) < 1 &&
                        Math.abs(y - one.y - one.r - 15) < 2,
                );
            proto.fillText = function (text, x, y) {
                const circle = under(this, x, y);
                this.canvas.drawn?.push({ text, x, y: circle ? circle.y - 8 : y, at: y });
                return fillText.call(this, text, x, y);
            };
        });
    }

    // The names on the picture, with their places on the page. A name that is there twice gives
    // the first one, which is that of a circle and not of a note.
    names() {
        return this.page.evaluate(() => {
            const canvas = [...document.querySelectorAll("canvas")].find((one) =>
                one.checkVisibility(),
            );
            const box = canvas.getBoundingClientRect();
            return Object.fromEntries(
                (canvas.drawn ?? [])
                    .map(({ text, x, y }) => [text, [x + box.left, y + box.top]])
                    .reverse(),
            );
        });
    }

    // The middle of a folder circle: its name is drawn a little above it.
    async circle(name) {
        const [x, y] = await this.page.until(`the circle ${name}`, async () => {
            return (await this.names())[name];
        });
        return [x, y + 8];
    }

    // The picture does not move any more.
    async rest() {
        let last = "";
        await this.page.until("a picture at rest", async () => {
            const now = JSON.stringify(await this.names());
            const same = now === last && now !== "{}";
            last = now;
            await this.world.sleep(400);
            return same;
        });
    }

    // The folder names that lie over each other on the picture.
    overlaps() {
        return this.page.evaluate(() => {
            const canvas = [...document.querySelectorAll("canvas")].find((one) =>
                one.checkVisibility(),
            );
            const pen = document.createElement("canvas").getContext("2d");
            pen.font = canvas.getContext("2d").font;
            const boxes = (canvas.drawn ?? []).map(({ text, x, at }) => {
                const half = pen.measureText(text).width / 2;
                return { text, left: x - half, right: x + half, top: at - 6, bottom: at + 6 };
            });
            return boxes.flatMap((a, index) =>
                boxes
                    .slice(index + 1)
                    .filter(
                        (b) =>
                            a.left < b.right &&
                            b.left < a.right &&
                            a.top < b.bottom &&
                            b.top < a.bottom,
                    )
                    .map((b) => `${a.text} on ${b.text}`),
            );
        });
    }

    static apart(names, one, two) {
        return Math.hypot(names[one][0] - names[two][0], names[one][1] - names[two][1]);
    }

    // The boxes of what is drawn now.
    box(selector) {
        return this.page.evaluate((wanted) => {
            return [...document.querySelectorAll(wanted)]
                .filter((one) => one.checkVisibility({ visibilityProperty: true }))
                .map((one) => {
                    const { left, right, top, bottom } = one.getBoundingClientRect();
                    return { text: one.textContent.trim(), left, right, top, bottom };
                });
        }, selector);
    }
}
