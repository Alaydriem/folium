import fs from "node:fs";
import path from "node:path";

// Drags files from the disk into the page, as the system does. The browser reads them itself.
export class FileDrag {
    // A green picture of 160 x 90.
    static PICTURE = [160, 90];

    constructor(session) {
        this.s = session;
        this.folder = path.join(session.run, "desktop");
        fs.mkdirSync(this.folder, { recursive: true });
    }

    path(name) {
        return path.join(this.folder, name);
    }

    file(name, content) {
        const file = this.path(name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
        return file;
    }

    async picture(name, color = "#4a8") {
        const bytes = await this.s.page.evaluate(
            async ([[width, height], color]) => {
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext("2d");
                context.fillStyle = color;
                context.fillRect(0, 0, width, height);
                const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
                return [...new Uint8Array(await blob.arrayBuffer())];
            },
            [FileDrag.PICTURE, color],
        );
        return this.file(name, Buffer.from(bytes));
    }

    // Moves the files over the point. With `via` they come over that point first, as a hand does:
    // a frame of an artifact tells the page nothing of a drag that starts inside it.
    async over(point, files, via = point) {
        this.cdp ??= await this.s.page.context().newCDPSession(this.s.page);
        const data = { items: [], files, dragOperationsMask: 1 };
        for (const [type, at] of [
            ["dragEnter", via],
            ["dragOver", via],
            ["dragOver", point],
            ["dragOver", point],
        ]) {
            await this.cdp.send("Input.dispatchDragEvent", { type, ...at, data });
            await this.s.page.waitForTimeout(120);
        }
        return data;
    }

    async dropAt(point, files, via) {
        await this.release(point, await this.over(point, files, via));
    }

    async release(point, data) {
        this.cdp ??= await this.s.page.context().newCDPSession(this.s.page);
        await this.cdp.send("Input.dispatchDragEvent", { type: "drop", ...point, data });
        await this.s.page.waitForTimeout(150);
    }

    // Drags a row of the file list with the mouse, as a person does.
    async row(row, target, position) {
        const { mouse } = this.s.page;
        const [from, to] = [await this.point(row), await this.point(target, position)];
        await mouse.move(from.x, from.y);
        await mouse.down();
        await mouse.move(from.x + 12, from.y + 4, { steps: 3 });
        await mouse.move(to.x, to.y, { steps: 12 });
        await this.s.page.waitForTimeout(200);
        await mouse.up();
        await this.s.page.waitForTimeout(150);
    }

    // `position` is from the top left of the element. Without one it is the middle.
    async point(locator, position) {
        const box = await locator.boundingBox();
        if (!box) throw new Error("the place of the drop is not in view");
        return {
            x: Math.round(box.x + (position?.x ?? box.width / 2)),
            y: Math.round(box.y + (position?.y ?? box.height / 2)),
        };
    }

    async drop(locator, files, position) {
        await this.dropAt(await this.point(locator, position), files);
    }

    async dropVia(first, locator, files) {
        await this.dropAt(await this.point(locator), files, await this.point(first));
    }
}
