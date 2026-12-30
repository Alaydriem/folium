import { Screen } from "../lib/Screen.mjs";

export class QuickFlow {
    name = "open many tabs in quick turn";
    // It is heavy, so it runs only when it is named.
    asked = true;

    static NOTES = [
        "Welcome.md",
        "Plants/Bean.md",
        "Plants/Squash.md",
        "Plants/Thyme.md",
        "Plants/Tomato.md",
        "Beds/North bed.md",
        "Beds/South bed.md",
        "Seasons/Spring plan.md",
        "Tools/Greenhouse.md",
        "Tools/Rain barrel.md",
    ];
    static ARTIFACTS = ["Artifacts/Home/Clock.html", "Artifacts/Home/Colour mixer.html"];

    async run(s) {
        await s.useRepo("garden");
        const screen = new Screen(s);
        const rows = [];
        for (const relative of [...QuickFlow.NOTES, ...QuickFlow.ARTIFACTS]) {
            await s.row(relative);
            rows.push(relative);
        }
        const bad = [];
        // The check must see an empty note, else its passes say nothing.
        for (const relative of ["Welcome.md", "Plants/Tomato.md"]) {
            await s.openNote("garden", relative);
            const whole = await screen.fault();
            const empty = await screen.fault(true);
            s.check(!whole && empty, `the check on ${relative}: whole ${whole}, emptied ${empty}`);
            s.note(`emptied by script, the check says: ${empty}`);
        }
        let opens = 0;
        const open = async (relative, newTab) => {
            const modifiers = newTab ? ["Control"] : [];
            await (await s.row(relative)).click({ modifiers });
        };
        const check = async (after) => {
            let fault = "";
            await s
                .until("a whole screen", async () => !(fault = await screen.fault()), 1500)
                .catch(async () => {
                    bad.push(`${after}: ${fault}`);
                    if (bad.length === 1) await s.shot("quick-empty-screen");
                });
        };
        // Notes come in a fixed order that visits each often.
        for (let at = 0; at < 60; at++) {
            const note = QuickFlow.NOTES[(at * 7) % QuickFlow.NOTES.length];
            await open(note, at % 3 === 0);
            opens++;
            if (at % 2) {
                // The next one comes before this one has settled.
                await s.page.waitForTimeout(120);
                await open(QuickFlow.NOTES[(at * 3 + 1) % QuickFlow.NOTES.length], false);
                opens++;
            }
            await check(`open ${at}`);
            if (at % 5 === 4) {
                await s.page.keyboard.press("Control+Tab");
                await s.page.waitForTimeout(120);
                await check(`Ctrl+Tab after ${at}`);
            }
            if (at % 12 === 6) {
                await open(QuickFlow.ARTIFACTS[(at >> 3) % 2], true);
                await check(`artifact after ${at}`);
            }
            if (at % 12 === 9) {
                const view = at % 24 === 9 ? "Graph" : "Artifacts";
                await s.view(view);
                await check(`${view} after ${at}`);
            }
        }
        const tabs = await s.tabs().count();
        for (let at = 0; at < tabs * 2; at++) {
            await s.page.keyboard.press("Control+Tab");
            await s.page.waitForTimeout(120);
            await check(`Ctrl+Tab round ${at}`);
        }
        s.note(`${opens} notes opened, ${tabs} tabs, ${bad.length} empty or wrong screens`);
        s.check(bad.length === 0, bad.slice(0, 5).join("; "));
    }
}
