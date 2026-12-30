import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { LargePictures } from "../lib/LargePictures.mjs";

// Large pictures show small copies in the list. A drawing with a script asks nobody, and a
// file that is no picture shows the drawing of its kind.
export class PictureFlow {
    name = "large pictures";
    // It is heavy, so it runs only when it is named.
    asked = true;

    static QUIET = 4000;

    async run(s) {
        const heard = [];
        const listener = net.createServer((socket) => {
            heard.push("a connection");
            socket.destroy();
        });
        await new Promise((done) => listener.listen(0, "127.0.0.1", done));
        const files = LargePictures.files(`127.0.0.1:${listener.address().port}`);
        try {
            for (const [name, data] of Object.entries(files)) {
                s.check(data.length > LargePictures.LIMIT, `${name} is only ${data.length}`);
                s.write("garden", `Pictures/${name}`, data);
            }
            await s.page.waitForTimeout(1500);
            await s.useRepo("garden");
            // With one notebook in view the cards do not name it.
            await s.notebook("shed", false);
            await s.view("Artifacts");
            const names = Object.keys(files).map((name) => `${path.parse(name).name}, Pictures`);
            const broken = names.pop();
            for (const name of names) {
                const card = await s.until(
                    `the small copy of ${name}`,
                    async () => {
                        const now = await s.page.evaluate(LargePictures.card, name);
                        return now?.copy && now.width && now;
                    },
                    60000,
                );
                s.check(card.width === 560, `the copy of ${name} is ${card.width} wide`);
                s.note(`${name}: a copy ${card.width} wide`);
            }
            await s.until(
                `the drawing for ${broken}`,
                async () => (await s.page.evaluate(LargePictures.card, broken))?.drawing,
                60000,
            );
            await s.sleep(PictureFlow.QUIET);
            s.check(heard.length === 0, `the outside server heard: ${heard}`);
            s.note(`${broken}: the drawing of its kind; the outside server heard nothing`);
            for (const name of [...names, broken]) {
                const title = name.split(",")[0].replaceAll(" ", "-");
                const card = s.page.locator(`[aria-label="${name}"]`);
                await card.screenshot({ path: path.join(s.shots, `large-${title}.png`) });
            }
            await s.shot("large-pictures");
        } finally {
            listener.close();
            for (const name of Object.keys(files)) {
                fs.rmSync(s.file("garden", `Pictures/${name}`), { force: true });
            }
        }
    }
}
