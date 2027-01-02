import { AddressFlow } from "../flows/AddressFlow.mjs";
import { AddFilesFlow } from "../flows/AddFilesFlow.mjs";
import { ArtifactFlow } from "../flows/ArtifactFlow.mjs";
import { BackgroundFlow } from "../flows/BackgroundFlow.mjs";
import { BrokenLinkFlow } from "../flows/BrokenLinkFlow.mjs";
import { CloneFlow } from "../flows/CloneFlow.mjs";
import { CodeBlockFlow } from "../flows/CodeBlockFlow.mjs";
import { CodeFileFlow } from "../flows/CodeFileFlow.mjs";
import { CoverFlow } from "../flows/CoverFlow.mjs";
import { DeletionFlow } from "../flows/DeletionFlow.mjs";
import { DragWindowFlow } from "../flows/DragWindowFlow.mjs";
import { ExternalContentFlow } from "../flows/ExternalContentFlow.mjs";
import { FolderLookFlow } from "../flows/FolderLookFlow.mjs";
import { FolderMenuFlow } from "../flows/FolderMenuFlow.mjs";
import { FoliumLinkFlow } from "../flows/FoliumLinkFlow.mjs";
import { FormatFlow } from "../flows/FormatFlow.mjs";
import { GraphFlow } from "../flows/GraphFlow.mjs";
import { GraphMapFlow } from "../flows/GraphMapFlow.mjs";
import { HtmlFlow } from "../flows/HtmlFlow.mjs";
import { InfoFlow } from "../flows/InfoFlow.mjs";
import { LengthFlow } from "../flows/LengthFlow.mjs";
import { LineEndFlow } from "../flows/LineEndFlow.mjs";
import { LinkFlow } from "../flows/LinkFlow.mjs";
import { LostTextFlow } from "../flows/LostTextFlow.mjs";
import { MoveFlow } from "../flows/MoveFlow.mjs";
import { NotebooksFlow } from "../flows/NotebooksFlow.mjs";
import { NoteWidthFlow } from "../flows/NoteWidthFlow.mjs";
import { OutsideFileFlow } from "../flows/OutsideFileFlow.mjs";
import { PasteFlow } from "../flows/PasteFlow.mjs";
import { PhoneBarFlow } from "../flows/PhoneBarFlow.mjs";
import { PickerFlow } from "../flows/PickerFlow.mjs";
import { PinFlow } from "../flows/PinFlow.mjs";
import { ProbeFlow } from "../flows/ProbeFlow.mjs";
import { RelationsFlow } from "../flows/RelationsFlow.mjs";
import { RelayFlow } from "../flows/RelayFlow.mjs";
import { ReportsFlow } from "../flows/ReportsFlow.mjs";
import { ScreensFlow } from "../flows/ScreensFlow.mjs";
import { SearchFlow } from "../flows/SearchFlow.mjs";
import { SelectEmbedFlow } from "../flows/SelectEmbedFlow.mjs";
import { SelectionFlow } from "../flows/SelectionFlow.mjs";
import { SplitDragFlow } from "../flows/SplitDragFlow.mjs";
import { FileOrderFlow } from "../flows/FileOrderFlow.mjs";
import { SplitFlow } from "../flows/SplitFlow.mjs";
import { SplitTouchFlow } from "../flows/SplitTouchFlow.mjs";
import { TreePicksFlow } from "../flows/TreePicksFlow.mjs";
import { SetFlow } from "../flows/SetFlow.mjs";
import { SetupFlow } from "../flows/SetupFlow.mjs";
import { SignOutFlow } from "../flows/SignOutFlow.mjs";
import { StartFlow } from "../flows/StartFlow.mjs";
import { StartsFlow } from "../flows/StartsFlow.mjs";
import { SyncFlow } from "../flows/SyncFlow.mjs";
import { TableFlow } from "../flows/TableFlow.mjs";
import { TrashFlow } from "../flows/TrashFlow.mjs";
import { TroubleFlow } from "../flows/TroubleFlow.mjs";
import { VersionsFlow } from "../flows/VersionsFlow.mjs";
import { WhatChangedFlow } from "../flows/WhatChangedFlow.mjs";
import { WindowFlow } from "../flows/WindowFlow.mjs";
import { WriteFlow } from "../flows/WriteFlow.mjs";
import { Flows } from "./Flows.mjs";

// Which flows run side by side. A group is one Folium, and its flows run one after the other.
export class Groups {
    static SIDE_BY_SIDE = {
        // The first start needs an app with no notebook.
        start: [StartFlow, SetupFlow],
        // The flows that send messages to a window or to the icon by the clock.
        window: [WindowFlow, DragWindowFlow, BackgroundFlow, StartsFlow],
        // Reads the clipboard from a frame.
        probe: [ProbeFlow],
        // Takes a notebook off the list and adds many, so it runs alone.
        notebooks: [NotebooksFlow],
        // Adds notebooks of its own to an app with none, so it runs alone.
        move: [MoveFlow, BrokenLinkFlow, FoliumLinkFlow, OutsideFileFlow],
        // The flows after the sync flow use its clones.
        sync: [CloneFlow, AddressFlow, SyncFlow, DeletionFlow, ScreensFlow, TroubleFlow],
        // The sync server holds a second ring for a minute, so its flow is long. It makes its own
        // repo.
        relay: [RelayFlow],
        // Needs an app with no notebook, and starts it again several times.
        reports: [ReportsFlow],
        files: [
            WriteFlow,
            PasteFlow,
            AddFilesFlow,
            LinkFlow,
            TableFlow,
            HtmlFlow,
            LineEndFlow,
            TrashFlow,
            SearchFlow,
            PickerFlow,
        ],
        views: [
            ArtifactFlow,
            SelectEmbedFlow,
            GraphFlow,
            GraphMapFlow,
            PinFlow,
            FolderLookFlow,
            FolderMenuFlow,
            CodeBlockFlow,
            CodeFileFlow,
            CoverFlow,
            SetFlow,
            SelectionFlow,
            TreePicksFlow,
            SplitDragFlow,
            FileOrderFlow,
            SplitFlow,
            SplitTouchFlow,
        ],
        text: [
            VersionsFlow,
            RelationsFlow,
            InfoFlow,
            FormatFlow,
            NoteWidthFlow,
            LengthFlow,
            PhoneBarFlow,
            ExternalContentFlow,
            LostTextFlow,
            WhatChangedFlow,
        ],
    };

    // These judge how long something takes, so they run when no other flow runs.
    static ALONE = {
        timed: [SignOutFlow],
    };

    // Each group is a window of its own, and more of them at once take too much of the computer.
    static WINDOWS = 3;

    // Runs each name, and starts the next one only when a window is free.
    static async sideBySide(names, run) {
        const waiting = [...names.entries()];
        const next = async () => {
            while (waiting.length) {
                const [at, name] = waiting.shift();
                await run(name, at);
            }
        };
        await Promise.all(Array.from({ length: Groups.WINDOWS }, next));
    }

    static names(table) {
        return Object.keys(table);
    }

    // The flows of a group, in the order of the whole list.
    static of(name) {
        const kinds = { ...Groups.SIDE_BY_SIDE, ...Groups.ALONE }[name];
        return Flows.all().filter((flow) => kinds.includes(flow.constructor));
    }

    // A flow that is in no group would never run. A heavy flow is in none: it runs only by name.
    static check() {
        const names = [...Groups.names(Groups.SIDE_BY_SIDE), ...Groups.names(Groups.ALONE)];
        const placed = names.flatMap((name) => Groups.of(name).map((flow) => flow.name));
        const usual = Flows.all().filter((flow) => !flow.asked);
        const lost = usual.filter((flow) => !placed.includes(flow.name));
        if (lost.length || placed.length !== usual.length) {
            throw new Error(
                `each usual flow is in one group: ${lost.map((f) => f.name).join(", ")}`,
            );
        }
    }
}
