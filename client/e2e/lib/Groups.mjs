import { AddressFlow } from "../flows/AddressFlow.mjs";
import { AddFilesFlow } from "../flows/AddFilesFlow.mjs";
import { ArtifactFlow } from "../flows/ArtifactFlow.mjs";
import { BackgroundFlow } from "../flows/BackgroundFlow.mjs";
import { BrokenLinkFlow } from "../flows/BrokenLinkFlow.mjs";
import { CloneFlow } from "../flows/CloneFlow.mjs";
import { CoverFlow } from "../flows/CoverFlow.mjs";
import { DeletionFlow } from "../flows/DeletionFlow.mjs";
import { DragWindowFlow } from "../flows/DragWindowFlow.mjs";
import { ExternalContentFlow } from "../flows/ExternalContentFlow.mjs";
import { FolderLookFlow } from "../flows/FolderLookFlow.mjs";
import { FolderMenuFlow } from "../flows/FolderMenuFlow.mjs";
import { FormatFlow } from "../flows/FormatFlow.mjs";
import { GraphFlow } from "../flows/GraphFlow.mjs";
import { GraphMapFlow } from "../flows/GraphMapFlow.mjs";
import { InfoFlow } from "../flows/InfoFlow.mjs";
import { LengthFlow } from "../flows/LengthFlow.mjs";
import { LineEndFlow } from "../flows/LineEndFlow.mjs";
import { LinkFlow } from "../flows/LinkFlow.mjs";
import { LostTextFlow } from "../flows/LostTextFlow.mjs";
import { MeasureFlow } from "../flows/MeasureFlow.mjs";
import { MoveFlow } from "../flows/MoveFlow.mjs";
import { NotebooksFlow } from "../flows/NotebooksFlow.mjs";
import { NotebooksSpeedFlow } from "../flows/NotebooksSpeedFlow.mjs";
import { NoteWidthFlow } from "../flows/NoteWidthFlow.mjs";
import { OpeningFlow } from "../flows/OpeningFlow.mjs";
import { PasteFlow } from "../flows/PasteFlow.mjs";
import { PhoneBarFlow } from "../flows/PhoneBarFlow.mjs";
import { PickerFlow } from "../flows/PickerFlow.mjs";
import { PictureFlow } from "../flows/PictureFlow.mjs";
import { PinFlow } from "../flows/PinFlow.mjs";
import { ProbeFlow } from "../flows/ProbeFlow.mjs";
import { QuickFlow } from "../flows/QuickFlow.mjs";
import { RareStatesFlow } from "../flows/RareStatesFlow.mjs";
import { RelationsFlow } from "../flows/RelationsFlow.mjs";
import { RelayFlow } from "../flows/RelayFlow.mjs";
import { ScreensFlow } from "../flows/ScreensFlow.mjs";
import { SearchFlow } from "../flows/SearchFlow.mjs";
import { SelectEmbedFlow } from "../flows/SelectEmbedFlow.mjs";
import { SelectionFlow } from "../flows/SelectionFlow.mjs";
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
import { WindowFlow } from "../flows/WindowFlow.mjs";
import { WriteFlow } from "../flows/WriteFlow.mjs";
import { Flows } from "./Flows.mjs";

// Which flows run side by side. A group is one Folium, and its flows run one after the other.
export class Groups {
    static SIDE_BY_SIDE = {
        // The first start needs an app with no notebook.
        start: [StartFlow, SetupFlow],
        // The flows that send messages to a window or to the icon by the clock. The quick tabs
        // need neither, and are here for the time.
        window: [QuickFlow, WindowFlow, DragWindowFlow, BackgroundFlow, StartsFlow],
        // Reads the clipboard from a frame.
        probe: [ProbeFlow],
        // Takes a notebook off the list and adds many, so it runs alone.
        notebooks: [NotebooksFlow],
        // Adds notebooks of its own to an app with none, so it runs alone.
        move: [MoveFlow, BrokenLinkFlow],
        // The flows after the sync flow use its clones.
        sync: [CloneFlow, AddressFlow, SyncFlow, DeletionFlow, ScreensFlow, TroubleFlow],
        // The sync server holds a second ring for a minute, so its flow is long. It makes its own
        // repo.
        relay: [RelayFlow],
        files: [
            WriteFlow,
            PasteFlow,
            AddFilesFlow,
            LinkFlow,
            TableFlow,
            LineEndFlow,
            TrashFlow,
            SearchFlow,
            PickerFlow,
        ],
        views: [
            ArtifactFlow,
            PictureFlow,
            SelectEmbedFlow,
            GraphFlow,
            GraphMapFlow,
            PinFlow,
            FolderLookFlow,
            FolderMenuFlow,
            CoverFlow,
            SetFlow,
            SelectionFlow,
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
            RareStatesFlow,
            LostTextFlow,
        ],
    };

    // These judge how long something takes, so they run when no other flow runs.
    // The speed of many notebooks takes off the sample notebooks, so it has its own Folium.
    static ALONE = {
        timed: [SignOutFlow, MeasureFlow, OpeningFlow],
        speed: [NotebooksSpeedFlow],
    };

    static names(table) {
        return Object.keys(table);
    }

    // The flows of a group, in the order of the whole list.
    static of(name) {
        const kinds = { ...Groups.SIDE_BY_SIDE, ...Groups.ALONE }[name];
        return Flows.all().filter((flow) => kinds.includes(flow.constructor));
    }

    // A flow that is in no group would never run.
    static check() {
        const names = [...Groups.names(Groups.SIDE_BY_SIDE), ...Groups.names(Groups.ALONE)];
        const placed = names.flatMap((name) => Groups.of(name).map((flow) => flow.name));
        const lost = Flows.all().filter((flow) => !placed.includes(flow.name));
        if (lost.length || placed.length !== Flows.all().length) {
            throw new Error(`each flow is in one group: ${lost.map((f) => f.name).join(", ")}`);
        }
    }
}
