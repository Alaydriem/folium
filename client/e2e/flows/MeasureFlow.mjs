import { spawnSync } from "node:child_process";

export class MeasureFlow {
    name = "measure start and typing with 5,000 notes";
    // It is heavy, so it runs only when it is named.
    asked = true;

    fill(s) {
        for (let at = 0; at < 5000; at++) {
            const next = (at + 1) % 5000;
            s.write(
                "large",
                `Folder ${at % 50}/Note ${at}.md`,
                `# Note ${at}\n\nA plain made-up line. See [[Note ${next}]].\n`,
            );
        }
    }

    // Lines of a real length, with the curly quotes that make words slower to count.
    big() {
        const line =
            "The **quick** gardener’s hose is “new”, see [[Note 1]] and water the mint.\n\n";
        return `# Big\n\n${line.repeat(Math.ceil((1 << 20) / Buffer.byteLength(line)))}`;
    }

    // The time from each key until the window has drawn what the key changed.
    async selecting(s) {
        await s.openNote("large", "Folder 0/Big.md");
        // Away from the links in the text: a press on one would open another note.
        await s.editor().click({ position: { x: 5, y: 10 } });
        await s.page.waitForTimeout(3000);
        await s.titled("Big");
        await s.page.evaluate(() => {
            window.drawn = [];
            window.addEventListener(
                "keydown",
                (event) => {
                    if (["Control", "Shift"].includes(event.key)) return;
                    requestAnimationFrame(() =>
                        setTimeout(() => window.drawn.push(performance.now() - event.timeStamp)),
                    );
                },
                true,
            );
        });
        const keys = ["Control+a", "Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft"];
        for (const [at, key] of keys.entries()) {
            await s.page.keyboard.press(key);
            await s.page.waitForFunction((count) => window.drawn.length > count, at, {
                timeout: 60000,
            });
            await s.page.waitForTimeout(500);
        }
        const [all, ...steps] = await s.page.evaluate(() => window.drawn);
        const list = steps.map((time) => time.toFixed(0)).join(", ");
        s.note(`a note of 1 MB: Ctrl+A ${all.toFixed(0)} ms, then Shift+Left ${list} ms`);
    }

    async run(s) {
        const root = s.folder("large");
        s.repos.large = { root };
        this.fill(s);
        s.write("large", "Folder 0/Big.md", this.big());
        spawnSync("git", ["init", "--initial-branch=main", root]);
        await s.addRepo(root);
        await s.openNote("large", "Folder 0/Note 0.md");
        await s.page.waitForTimeout(4000);
        const times = [];
        for (let run = 0; run < 3; run++) {
            await s.stop();
            await s.start();
            await s.page.waitForFunction(
                () => document.querySelector(".cm-content")?.textContent.includes("made-up line"),
                null,
                { polling: "raf", timeout: 30000 },
            );
            times.push(Date.now() - s.app.startedAt);
            await s.page.waitForTimeout(1500);
        }
        s.note(`start to first note with 5,000 notes: ${times.join(", ")} ms`);

        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.evaluate(() => {
            window.typing = [];
            let from = null;
            window.addEventListener("keydown", (event) => (from = event.timeStamp), true);
            new MutationObserver(() => {
                if (from === null) return;
                const start = from;
                from = null;
                // The layout of the new letter is part of the delay.
                document.body.offsetHeight;
                window.typing.push(performance.now() - start);
            }).observe(document.querySelector(".cm-content"), {
                subtree: true,
                childList: true,
                characterData: true,
            });
        });
        await s.page.keyboard.type("the quick made up gardener waters every bed ".repeat(4), {
            delay: 30,
        });
        const delays = (await s.page.evaluate(() => window.typing)).sort((a, b) => a - b);
        const at = (part) => delays[Math.floor((delays.length - 1) * part)].toFixed(1);
        const line = `typing delay, key to drawn text, ${delays.length} keys: median ${at(0.5)} ms, 95th ${at(0.95)} ms, worst ${at(1)} ms`;
        s.note(line);
        await this.selecting(s);
        const median = [...times].sort((a, b) => a - b)[1];
        s.check(median < 1500, `start to first note: ${median} ms, the limit is 1500`);
        s.check(Number(at(0.95)) < 16, line);
    }
}
