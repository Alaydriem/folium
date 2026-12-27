// What the screen that shows holds, to hold against the tab that is chosen.
export class Screen {
    constructor(session) {
        this.s = session;
    }

    // The title of the note that shows. A note whose first line repeats its name has no heading
    // over its text, so that line is the title.
    title() {
        return this.s.page.evaluate(() => {
            const note = [...document.querySelectorAll(".screen")]
                .find((one) => !one.hidden)
                ?.querySelector("div.note");
            const title = note?.querySelector("h1") ?? note?.querySelector(".cm-line");
            return title?.innerText.replace(/^#+\s*/, "").trim() ?? null;
        });
    }

    // Null when the screen shows its title and its content, else what is wrong. `emptied` takes
    // the text of the note away for the time of the look, to prove that the check can fail.
    fault(emptied = false) {
        return this.s.page.evaluate((emptied) => {
            const tab = document.querySelector('[role="tab"][aria-selected="true"]');
            const name = tab?.innerText.trim();
            if (!name) return "no chosen tab";
            const screen = [...document.querySelectorAll(".screen")].find((one) => !one.hidden);
            if (!screen) return `${name}: no screen`;
            const seen = (element) => {
                const box = element?.getBoundingClientRect();
                return !!box && box.width > 0 && box.height > 0 && box.top < innerHeight;
            };
            const note = screen.querySelector("div.note");
            if (note) {
                const text = note.querySelector(".cm-content");
                const taken = emptied && text ? [...text.childNodes] : null;
                if (taken) text.replaceChildren();
                const look = () => {
                    if (!seen(text) || !text.innerText.trim()) return `${name}: no text`;
                    const title = note.querySelector("h1") ?? text.querySelector(".cm-line");
                    const shown = title?.innerText.replace(/^#+\s*/, "").trim();
                    if (shown !== name) return `${name}: title "${shown}"`;
                    if (!seen(title) || title.getBoundingClientRect().top < 40) {
                        return `${name}: the title is out of view`;
                    }
                    return null;
                };
                const fault = look();
                if (taken) text.replaceChildren(...taken);
                return fault;
            }
            if (name === "Graph") {
                const drawn = seen(screen.querySelector("canvas"));
                return drawn && /\d+ notes/.test(screen.innerText) ? null : "Graph: not drawn";
            }
            if (name === "Artifacts") {
                const cards = screen.querySelectorAll("button.card").length;
                return screen.innerText.includes("Artifacts") && cards ? null : "Artifacts: empty";
            }
            const drawn = seen(screen.querySelector("iframe"));
            return drawn && screen.innerText.includes(name) ? null : `${name}: empty screen`;
        }, emptied);
    }
}
