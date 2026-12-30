// Drives the debug APK on an emulator: node run.mjs [--list] [part of a flow name]
import { spawnSync } from "node:child_process";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";
import { Certificates } from "./Certificates.mjs";
import { BackFlow } from "./flows/BackFlow.mjs";
import { BackupFlow } from "./flows/BackupFlow.mjs";
import { ChooseFlow } from "./flows/ChooseFlow.mjs";
import { CodeBlockFlow } from "./flows/CodeBlockFlow.mjs";
import { CodeFileFlow } from "./flows/CodeFileFlow.mjs";
import { ContextFlow } from "./flows/ContextFlow.mjs";
import { DetailsFlow } from "./flows/DetailsFlow.mjs";
import { EndedProcessFlow } from "./flows/EndedProcessFlow.mjs";
import { ExternalFlow } from "./flows/ExternalFlow.mjs";
import { FilesFlow } from "./flows/FilesFlow.mjs";
import { FoliumLinkFlow } from "./flows/FoliumLinkFlow.mjs";
import { FormatFlow } from "./flows/FormatFlow.mjs";
import { GraphFlow } from "./flows/GraphFlow.mjs";
import { HiddenFlow } from "./flows/HiddenFlow.mjs";
import { LargeTextFlow } from "./flows/LargeTextFlow.mjs";
import { LeaveFlow } from "./flows/LeaveFlow.mjs";
import { LeftLockFlow } from "./flows/LeftLockFlow.mjs";
import { LockedFlow } from "./flows/LockedFlow.mjs";
import { MoveFlow } from "./flows/MoveFlow.mjs";
import { NestedFlow } from "./flows/NestedFlow.mjs";
import { NoticeFlow } from "./flows/NoticeFlow.mjs";
import { OfflineFlow } from "./flows/OfflineFlow.mjs";
import { PickerFlow } from "./flows/PickerFlow.mjs";
import { PictureFlow } from "./flows/PictureFlow.mjs";
import { PlannedFlow } from "./flows/PlannedFlow.mjs";
import { PreviewFlow } from "./flows/PreviewFlow.mjs";
import { PushFlow } from "./flows/PushFlow.mjs";
import { RefusedFlow } from "./flows/RefusedFlow.mjs";
import { RelayFlow } from "./flows/RelayFlow.mjs";
import { ResetFlow } from "./flows/ResetFlow.mjs";
import { ReturnFlow } from "./flows/ReturnFlow.mjs";
import { SetupFlow } from "./flows/SetupFlow.mjs";
import { SheetFlow } from "./flows/SheetFlow.mjs";
import { StoppedJobFlow } from "./flows/StoppedJobFlow.mjs";
import { UntouchedFlow } from "./flows/UntouchedFlow.mjs";
import { VersionsFlow } from "./flows/VersionsFlow.mjs";
import { Phone } from "./Phone.mjs";
import { PhoneWorld } from "./PhoneWorld.mjs";
import { TimeLimit } from "./TimeLimit.mjs";

const APK = path.join(
    Paths.client,
    "src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk",
);

// A flow with no limit of its own fails after this time, and the next one runs.
const LIMIT = 6 * 60_000;

const flows = [
    new PushFlow(),
    new ChooseFlow(),
    new CodeBlockFlow(),
    new CodeFileFlow(),
    new ContextFlow(),
    new LeaveFlow(),
    new RelayFlow(),
    new OfflineFlow(),
    new EndedProcessFlow(),
    new LeftLockFlow(),
    new LockedFlow(),
    new BackFlow(),
    new ReturnFlow(),
    new UntouchedFlow(),
    new StoppedJobFlow(),
    new NoticeFlow(),
    new RefusedFlow(),
    new PlannedFlow(),
    new FoliumLinkFlow(),
    new FormatFlow(),
    new DetailsFlow(),
    new SheetFlow(),
    new ExternalFlow(),
    new PreviewFlow(),
    new PictureFlow(),
    new PickerFlow(),
    new BackupFlow(),
    new GraphFlow(),
    new ResetFlow(),
    new FilesFlow(),
    new NestedFlow(),
    new HiddenFlow(),
    new MoveFlow(),
    new VersionsFlow(),
    new SetupFlow(),
    new LargeTextFlow(),
];
const args = process.argv.slice(2);
// More than one part may be given, with a comma between them.
const wanted = args.find((arg) => arg !== "--list")?.split(",");
// A heavy flow, or one that needs more than a usual emulator, runs only when it is named.
const chosen = flows.filter((flow) =>
    wanted ? wanted.some((part) => flow.name.includes(part)) : !flow.asked,
);
if (!wanted) {
    const left = flows.filter((flow) => flow.asked);
    console.log(`left out, run by name: ${left.map((flow) => flow.name).join(", ")}`);
}
// Says what would run, and starts nothing.
if (args.includes("--list")) {
    for (const flow of chosen) console.log(flow.name);
    process.exit(0);
}

const phone = process.env.FOLIUM_PHONE_SERIAL
    ? new Phone(process.env.FOLIUM_PHONE_SERIAL)
    : Phone.only();
Certificates.ensure();
if (!process.env.FOLIUM_E2E_NO_BUILD) {
    // The build trusts the root of the test server. A release build refuses this variable.
    const built = spawnSync("mise", ["run", "build-android"], {
        cwd: Paths.root,
        env: { ...process.env, FOLIUM_TEST_ROOT: Certificates.root() },
        shell: true,
        stdio: "inherit",
    });
    if (built.status !== 0) process.exit(built.status ?? 1);
}
phone.install(process.env.FOLIUM_PHONE_APK ?? APK);

let failures = 0;
for (const flow of chosen) {
    const started = Date.now();
    const seconds = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
    const world = new PhoneWorld(phone, flow.name);
    world.notices = flow.notices ?? world.notices;
    world.empty = flow.empty ?? false;
    try {
        await TimeLimit.run(flow.limit ?? LIMIT, async () => {
            await world.start();
            await flow.run(world);
        });
        console.log(`PASS  ${flow.name} (${seconds()})`);
    } catch (error) {
        failures++;
        world.say(`failed: ${error.message}`);
        console.log(`FAIL  ${flow.name} (${seconds()}): ${error.message}`);
    } finally {
        console.log(`      ${world.keep(flow.name.replaceAll(" ", "-"))}`);
        await world.stop();
    }
}
console.log(`${chosen.length - failures} of ${chosen.length} flows passed`);
process.exit(failures || !chosen.length ? 1 : 0);
