// Drives the release build through the daily work: node run.mjs [part of a flow name]
import fs from "node:fs";
import path from "node:path";
import { AddressFlow } from "./flows/AddressFlow.mjs";
import { AddFilesFlow } from "./flows/AddFilesFlow.mjs";
import { ArtifactFlow } from "./flows/ArtifactFlow.mjs";
import { CloneFlow } from "./flows/CloneFlow.mjs";
import { CoverFlow } from "./flows/CoverFlow.mjs";
import { DeletionFlow } from "./flows/DeletionFlow.mjs";
import { FormatFlow } from "./flows/FormatFlow.mjs";
import { GraphFlow } from "./flows/GraphFlow.mjs";
import { GraphMapFlow } from "./flows/GraphMapFlow.mjs";
import { ExternalContentFlow } from "./flows/ExternalContentFlow.mjs";
import { FolderLookFlow } from "./flows/FolderLookFlow.mjs";
import { InfoFlow } from "./flows/InfoFlow.mjs";
import { LineEndFlow } from "./flows/LineEndFlow.mjs";
import { LostTextFlow } from "./flows/LostTextFlow.mjs";
import { LinkFlow } from "./flows/LinkFlow.mjs";
import { MeasureFlow } from "./flows/MeasureFlow.mjs";
import { OpeningFlow } from "./flows/OpeningFlow.mjs";
import { PasteFlow } from "./flows/PasteFlow.mjs";
import { PinFlow } from "./flows/PinFlow.mjs";
import { ProbeFlow } from "./flows/ProbeFlow.mjs";
import { QuickFlow } from "./flows/QuickFlow.mjs";
import { RareStatesFlow } from "./flows/RareStatesFlow.mjs";
import { RelationsFlow } from "./flows/RelationsFlow.mjs";
import { ScreensFlow } from "./flows/ScreensFlow.mjs";
import { SelectEmbedFlow } from "./flows/SelectEmbedFlow.mjs";
import { SearchFlow } from "./flows/SearchFlow.mjs";
import { SyncFlow } from "./flows/SyncFlow.mjs";
import { TrashFlow } from "./flows/TrashFlow.mjs";
import { TroubleFlow } from "./flows/TroubleFlow.mjs";
import { WindowFlow } from "./flows/WindowFlow.mjs";
import { WriteFlow } from "./flows/WriteFlow.mjs";
import { Build } from "./lib/Build.mjs";
import { Session } from "./lib/Session.mjs";

const sync = new SyncFlow();
const flows = [
    new WriteFlow(),
    new PasteFlow(),
    new AddFilesFlow(),
    new LinkFlow(),
    new ArtifactFlow(),
    new SelectEmbedFlow(),
    new GraphFlow(),
    new GraphMapFlow(),
    new LineEndFlow(),
    new QuickFlow(),
    new WindowFlow(),
    new CloneFlow(),
    new AddressFlow(),
    sync,
    new DeletionFlow(sync),
    new TrashFlow(),
    new SearchFlow(),
    new ScreensFlow(),
    new PinFlow(),
    new FolderLookFlow(),
    new CoverFlow(),
    new RelationsFlow(),
    new InfoFlow(),
    new FormatFlow(),
    new ExternalContentFlow(),
    new RareStatesFlow(),
    new LostTextFlow(),
    new MeasureFlow(),
    new OpeningFlow(),
    new TroubleFlow(),
    new ProbeFlow(),
];
// More than one part may be given, with a comma between them.
const wanted = process.argv[2]?.split(",");
const chosen = flows.filter((flow) => !wanted || wanted.some((part) => flow.name.includes(part)));

if (!process.env.FOLIUM_E2E_NO_BUILD) new Build().ensure();
const session = new Session();
session.clear();
let failures = 0;
const lines = [];
const say = (line) => {
    lines.push(line);
    console.log(line);
};
try {
    await session.start();
    await session.page.waitForTimeout(1500);
    await session.shot("start");
    await session.addRepo(session.sample("garden"));
    await session.addRepo(session.sample("shed"));
    for (const flow of chosen) {
        const started = Date.now();
        const seconds = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
        session.notes = [];
        session.app.errors.length = 0;
        try {
            await session.reset();
            await flow.run(session);
            say(`PASS  ${flow.name} (${seconds()})`);
        } catch (error) {
            failures++;
            say(`FAIL  ${flow.name} (${seconds()}): ${error.message.split("\n").join(" ")}`);
            await session.shot(`fail-${flow.name.replaceAll(" ", "-")}`).catch(() => {});
        }
        for (const note of session.notes) say(`      ${note}`);
        for (const error of new Set(session.app.errors)) say(`      page error: ${error}`);
    }
} finally {
    await session.stop();
}
say(`${chosen.length - failures} of ${chosen.length} flows passed`);
fs.writeFileSync(path.join(session.shots, "e2e.txt"), `${lines.join("\n")}\n`);
process.exit(failures || !chosen.length ? 1 : 0);
