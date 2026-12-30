import { spawnSync } from "node:child_process";

export class OpeningFlow {
    name = "measure opening a note with its panel";
    asked = true;

    static NOTES = 4500;
    static COMMITS = 3000;

    // One stream for git: writing 3,000 commits one by one takes minutes.
    history() {
        const lines = [];
        const file = (path, text) =>
            lines.push(`M 100644 inline ${path}`, `data ${Buffer.byteLength(text)}`, text);
        for (let at = 0; at < OpeningFlow.COMMITS; at++) {
            const time = 1600000000 + at * 3600;
            const word = `change ${at}`;
            lines.push(
                "commit refs/heads/main",
                `committer Tester <tester@example.invalid> ${time} +0000`,
            );
            lines.push(`data ${word.length}`, word);
            if (at === 0) {
                for (let note = 0; note < OpeningFlow.NOTES; note++) {
                    file(
                        `Folder ${note % 45}/Note ${note}.md`,
                        `Bed ${note}, see [[Note ${note + 1}]].\n`,
                    );
                }
            } else {
                // The notes that are opened have their only commit at the far end of the history.
                file(`Folder 1/Note ${1 + 45 * (at % 90)}.md`, `Bed, turned ${at} times.\n`);
            }
        }
        return `${lines.join("\n")}\n`;
    }

    // Times from the press on the row until the text shows, and until the dates show.
    async open(s, note, dates) {
        const row = await s.row(`Folder 0/Note ${note}.md`);
        await s.page.evaluate(
            ([text, dates]) => {
                window.opened = new Promise((done) => {
                    let from = 0;
                    let shown = 0;
                    window.addEventListener("click", () => (from = performance.now()), {
                        capture: true,
                        once: true,
                    });
                    const look = () => {
                        const seen = [...document.querySelectorAll(".cm-content")].some(
                            (found) => found.checkVisibility() && found.textContent.includes(text),
                        );
                        if (from && !shown && seen) shown = performance.now() - from;
                        const panel = [...document.querySelectorAll(".fact")].find((fact) =>
                            fact.textContent.includes("Created"),
                        );
                        const dated = !dates || /\d{4}|Not known/.test(panel?.textContent ?? "");
                        if (shown && dated) done([shown, performance.now() - from]);
                        else requestAnimationFrame(look);
                    };
                    look();
                });
            },
            [`Bed ${note},`, dates],
        );
        await row.click();
        const times = await s.page.evaluate(() => window.opened);
        await s.page.waitForTimeout(250);
        return times;
    }

    middle(times) {
        return [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];
    }

    async run(s) {
        const root = s.folder("opening");
        s.repos.opening = { root };
        const git = (args, input) => {
            const done = spawnSync("git", args, { cwd: root, input, maxBuffer: 1 << 28 });
            s.check(done.status === 0, `git ${args[0]}: ${done.stderr}`);
        };
        spawnSync("git", ["init", "-q", "--initial-branch=main", root]);
        git(["fast-import", "--quiet"], this.history());
        git(["reset", "-q", "--hard"]);
        await s.addRepo(root);
        await s.size([1440, 900]);
        await s.openNote("opening", "Folder 0/Note 0.md");
        await s.page.waitForTimeout(3000);

        const button = s.page.getByRole("button", { name: "Note details", exact: true });
        const panel = s.page.getByRole("region", { name: "Note details" }).locator("visible=true");
        const times = { open: [], closed: [], dates: [] };
        let note = 45;
        // The two cases take turns, so that a busy computer slows both.
        for (let round = 0; round < 4; round++) {
            for (const state of ["open", "closed"]) {
                const shown = (await panel.count()) > 0;
                if (shown !== (state === "open")) await button.locator("visible=true").click();
                for (let time = 0; time < 5; time++, note += 45) {
                    const [text, dates] = await this.open(s, note, state === "open");
                    times[state].push(text);
                    if (state === "open") times.dates.push(dates);
                }
            }
        }
        if ((await panel.count()) === 0) await button.locator("visible=true").click();
        await s.size(null);
        const [open, closed, dates] = ["open", "closed", "dates"].map((name) =>
            this.middle(times[name]),
        );
        s.note(
            `text shows after ${open.toFixed(0)} ms with the panel open, ${closed.toFixed(0)} ms with it closed; dates after ${dates.toFixed(0)} ms (medians, ${OpeningFlow.NOTES} notes, ${OpeningFlow.COMMITS} commits)`,
        );
        s.check(
            open - closed <= 50,
            `the panel makes a note ${(open - closed).toFixed(0)} ms later`,
        );
    }
}
