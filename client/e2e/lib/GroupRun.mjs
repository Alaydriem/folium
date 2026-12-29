import fs from "node:fs";
import path from "node:path";
import { Owned } from "./Owned.mjs";
import { Paths } from "./Paths.mjs";
import { Session } from "./Session.mjs";

// Runs flows one after the other on one Folium, and says one line for each.
export class GroupRun {
    constructor(flows) {
        this.flows = flows;
        this.lines = [];
    }

    say(line) {
        this.lines.push(line);
        console.log(line);
    }

    end(owned) {
        try {
            for (const pid of owned.end()) this.say(`      ended a process that was left: ${pid}`);
        } catch (error) {
            this.say(`      ${error.message.split("\n")[0]}`);
        }
    }

    async run() {
        const session = new Session();
        session.clear();
        const owned = new Owned();
        owned.clear();
        // What this process starts itself, also outside the app of the session.
        owned.record(process.pid, Date.now() - process.uptime() * 1000, { owner: true });
        let failures = 0;
        try {
            await session.start();
            // A program that does not take the name of the group would share its folders.
            session.check(
                fs.existsSync(Paths.data) || fs.existsSync(Paths.local),
                `the program does not use ${Paths.IDENTIFIER}: build it again`,
            );
            await session.page.waitForTimeout(1500);
            await session.shot("start");
            // A bare flow needs an app with no notebook, so it goes before the samples come.
            const bare = this.flows.filter((flow) => flow.bare);
            let sampled = false;
            for (const flow of [...bare, ...this.flows.filter((one) => !one.bare)]) {
                if (!flow.bare && !sampled) {
                    await session.addRepo(session.sample("garden"));
                    await session.addRepo(session.sample("shed"));
                    sampled = true;
                }
                const started = Date.now();
                const seconds = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
                session.notes = [];
                session.app.errors.length = 0;
                try {
                    await session.reset();
                    if (!flow.bare) await session.showAll();
                    await flow.run(session);
                    this.say(`PASS  ${flow.name} (${seconds()})`);
                } catch (error) {
                    failures++;
                    const why = error.message.split("\n").join(" ");
                    this.say(`FAIL  ${flow.name} (${seconds()}): ${why}`);
                    const picture = `fail-${flow.name.replaceAll(" ", "-")}`;
                    await session.shot(picture).catch(() => {});
                    // A flow that failed can leave a page that answers no more, and the next
                    // flow would wait for it with no end.
                    await session.stop();
                    // An app that restarted itself would keep the port and the folders.
                    this.end(owned);
                    await session.start().catch((failed) => {
                        this.say(`      no new start: ${failed.message.split("\n")[0]}`);
                    });
                }
                for (const note of session.notes) this.say(`      ${note}`);
                for (const error of new Set(session.app.errors)) {
                    this.say(`      page error: ${error}`);
                }
            }
        } finally {
            await session.stop();
            this.end(owned);
        }
        this.say(`${this.flows.length - failures} of ${this.flows.length} flows passed`);
        fs.writeFileSync(path.join(session.shots, "e2e.txt"), `${this.lines.join("\n")}\n`);
        return failures;
    }
}
