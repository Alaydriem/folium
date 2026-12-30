import net from "node:net";
import path from "node:path";
import fs from "node:fs";
import { LargePictures } from "../../lib/LargePictures.mjs";

// Large pictures show small copies in the list of the phone. A drawing with a script asks
// nobody, and a file that is no picture shows the drawing of its kind.
export class PictureFlow {
    name = "large pictures";
    // It is heavy, so it runs only when it is named.
    asked = true;

    static QUIET = 4000;
    static WAIT = 90_000;

    async run(w) {
        const heard = [];
        const listener = net.createServer((socket) => {
            heard.push("a connection");
            socket.destroy();
        });
        await new Promise((done) => listener.listen(0, "127.0.0.1", done));
        try {
            await this.steps(w, `10.0.2.2:${listener.address().port}`, heard);
        } finally {
            listener.close();
        }
    }

    async steps(w, host, heard) {
        const files = LargePictures.files(host);
        for (const [name, data] of Object.entries(files)) w.server.write(name, data);
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await page.press("Artifacts");
        const names = Object.keys(files).map((name) => path.parse(name).name);
        const broken = names.pop();
        for (const name of names) {
            const card = await w.until(
                `the small copy of ${name}`,
                async () => {
                    const now = await page.evaluate(LargePictures.card, name);
                    return now?.copy && now.width && now;
                },
                PictureFlow.WAIT,
            );
            w.check(card.width === 560, `the copy of ${name} is ${card.width} wide`);
            w.say(`${name}: a copy ${card.width} wide`);
        }
        await w.until(
            `the drawing for ${broken}`,
            async () => (await page.evaluate(LargePictures.card, broken))?.drawing,
            PictureFlow.WAIT,
        );
        await w.sleep(PictureFlow.QUIET);
        w.check(heard.length === 0, `the outside server heard: ${heard}`);
        w.say(`${broken}: the drawing of its kind; the outside server heard nothing`);
        await page.evaluate(LargePictures.card, names[0]);
        await w.sleep(500);
        w.picture("large-pictures");
        w.sound();
    }
}
