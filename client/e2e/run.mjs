// Drives the release build through the daily work, in groups that run side by side:
// node run.mjs [--list] [part of a flow name]
import { fileURLToPath } from "node:url";
import { Build } from "./lib/Build.mjs";
import { Flows } from "./lib/Flows.mjs";
import { GroupRun } from "./lib/GroupRun.mjs";
import { Groups } from "./lib/Groups.mjs";
import { Owned } from "./lib/Owned.mjs";
import { ParallelRun } from "./lib/ParallelRun.mjs";
import { Paths } from "./lib/Paths.mjs";
import { Ports } from "./lib/Ports.mjs";
import { Quiet } from "./lib/Quiet.mjs";

const args = process.argv.slice(2);
// Says what would run, and starts nothing.
const list = args.includes("--list");

// No app starts on the screen of the person.
if (!list && !Quiet.on) process.exit(Quiet.run(process.argv.slice(1)));

// More than one part may be given, with a comma between them.
const wanted = args.find((arg) => arg !== "--list")?.split(",");
const group = process.env.FOLIUM_E2E_GROUP;
// A heavy flow runs only when its full name is given.
const chosen = Flows.all().filter((flow) =>
    wanted
        ? wanted.some((part) => (flow.asked ? flow.name === part : flow.name.includes(part)))
        : !flow.asked,
);
if (!wanted && !group) {
    const left = Flows.all().filter((flow) => flow.asked);
    console.log(`left out, run by name: ${left.map((flow) => flow.name).join(", ")}`);
}
if (list) {
    for (const flow of chosen) console.log(flow.name);
    process.exit(0);
}
const started = Date.now();
if (!group && !process.env.FOLIUM_E2E_NO_BUILD) new Build().ensure(chosen);
const build = (Date.now() - started) / 1000;

let failures;
if (group) {
    failures = await new GroupRun(Groups.of(group)).run();
} else if (wanted) {
    Paths.PORT = await Ports.take(Paths.PORT);
    // A run that is stopped leaves no app that restarted itself. The record is emptied first: the
    // processes of an earlier run are not of this one.
    new Owned().clear();
    for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) {
        process.on(signal, () => {
            new Owned().end();
            process.exit(1);
        });
    }
    failures = (await new GroupRun(chosen).run()) || !chosen.length;
} else {
    failures = await new ParallelRun(fileURLToPath(import.meta.url)).run(build);
}
process.exit(failures ? 1 : 0);
