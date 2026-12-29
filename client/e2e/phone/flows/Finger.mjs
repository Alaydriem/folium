// Touches the screen of the emulator where the page shows something. Android gets the touch, as
// from a person, so its own selection, its handles and its keyboard take part.
export class Finger {
    constructor(world, page) {
        this.world = world;
        this.page = page;
        this.corner = null;
    }

    // Where the page starts on the screen. The status bar of Android lies above it.
    start() {
        const { phone } = this.world;
        const web = phone
            .screen()
            .match(/class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]/);
        this.world.check(web, "no page on the screen");
        return web.slice(1).map(Number);
    }

    // The box of some words in the text of the note that a finger can reach now, or null.
    words(wanted) {
        return this.page.evaluate((words) => {
            const text = [...document.querySelectorAll(".cm-content")].find((one) =>
                one.checkVisibility(),
            );
            if (!text) return null;
            const walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
            while (walk.nextNode()) {
                const from = walk.currentNode.data.indexOf(words);
                if (from < 0) continue;
                const range = document.createRange();
                range.setStart(walk.currentNode, from);
                range.setEnd(walk.currentNode, from + words.length);
                const { left, right, top, bottom } = range.getBoundingClientRect();
                const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
                return text.contains(hit) ? { left, right, top, bottom } : null;
            }
            return null;
        }, wanted);
    }

    // The box of the control with this label that a finger can reach now, or null. `within` is the
    // part of the page to look in.
    control(label, within = "body") {
        const find = (wanted, part) => {
            const all = document.querySelectorAll("button, [role^=menuitem], [role=tab]");
            for (const one of all) {
                if (!one.closest(part)) continue;
                const name = one.getAttribute("aria-label") ?? one.innerText.trim();
                if (name !== wanted && !name.startsWith(`${wanted}: `)) continue;
                const { left, right, top, bottom } = one.getBoundingClientRect();
                const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
                if (one.contains(hit)) return { left, right, top, bottom };
            }
            return null;
        };
        return this.page.evaluate(find, label, within);
    }

    async pixels(x, y) {
        const scale = await this.page.evaluate(() => devicePixelRatio);
        this.corner ??= this.start();
        const [left, top] = this.corner;
        return [Math.round(left + x * scale), Math.round(top + y * scale)];
    }

    async tapAt(x, y) {
        this.world.phone.tap(await this.pixels(x, y));
    }

    async tap(label, within) {
        // A box that still moves gives a touch beside the control.
        let last = "";
        const box = await this.page.until(`within reach: ${label}`, async () => {
            const now = await this.control(label, within);
            const same = now && JSON.stringify(now) === last;
            last = JSON.stringify(now);
            return same && now;
        });
        await this.tapAt((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    }

    async hold(words) {
        const box = await this.page.until(`in the note: ${words}`, () => this.words(words));
        const at = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
        await this.drag(at, at, 900);
    }

    async drag(from, to, ms) {
        const points = [...(await this.pixels(...from)), ...(await this.pixels(...to))];
        this.world.phone.shell("input", "swipe", ...points.map(String), String(ms));
    }

    // A finger that goes down and stays, for a hold. `move` and `up` follow it.
    async down(x, y) {
        this.at = [x, y];
        await this.motion("DOWN", x, y);
    }

    // In steps, so that the page sees the finger on its way.
    async move(x, y, steps = 6) {
        const [fromX, fromY] = this.at;
        for (let step = 1; step <= steps; step++) {
            const part = step / steps;
            await this.motion("MOVE", fromX + (x - fromX) * part, fromY + (y - fromY) * part);
        }
        this.at = [x, y];
    }

    async up() {
        await this.motion("UP", ...this.at);
    }

    async motion(action, x, y) {
        const point = await this.pixels(x, y);
        this.world.phone.shell("input", "motionevent", action, ...point.map(String));
    }

    selected() {
        return this.page.evaluate(() => getSelection().toString());
    }

    keyboard() {
        return /mInputShown=true/.test(this.world.phone.shell("dumpsys", "input_method"));
    }
}
