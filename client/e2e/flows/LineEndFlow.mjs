import fs from "node:fs";

export class LineEndFlow {
    name = "open and save with every line end";

    cases() {
        const body = (end) => ["alpha", "", "- [ ] beta  ", "gamma"].join(end);
        return {
            "End LF": `${body("\n")}\n`,
            "End CRLF": `${body("\r\n")}\r\n`,
            "End CR": `${body("\r")}\r`,
            "End mixed": "alpha\r\nbeta\ngamma\rdelta\r\n\nlast\n",
            "End BOM": `﻿${body("\r\n")}\r\n`,
            "End without last": body("\n"),
            "End tabs": "alpha\n\n\tone\ttwo\t\n\n\n",
        };
    }

    async run(s) {
        const failed = [];
        const cases = this.cases();
        for (const [name, text] of Object.entries(cases)) {
            s.write("garden", `Ends/${name}.md`, text);
        }
        await s.page.waitForTimeout(1000);
        for (const [name, text] of Object.entries(cases)) {
            const relative = `Ends/${name}.md`;
            await s.openNote("garden", relative);
            const read = () => fs.readFileSync(s.file("garden", relative));
            await s.page.waitForTimeout(1300);
            if (!read().equals(Buffer.from(text))) failed.push(`${name}: opening changed the file`);
            await s.editor().click();
            await s.page.keyboard.press("Control+Home");
            await s.page.keyboard.press("End");
            await s.page.keyboard.type("x");
            const wanted = Buffer.from(text.replace("alpha", "alphax"));
            await s
                .until("the save", () => read().equals(wanted), 4000)
                .catch(() =>
                    failed.push(`${name}: after one letter ${JSON.stringify(read().toString())}`),
                );
            await s.page.keyboard.press("Control+w");
        }
        s.check(failed.length === 0, failed.join("; "));
    }
}
