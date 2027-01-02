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
import { MeasureFlow } from "../flows/MeasureFlow.mjs";
import { MoveFlow } from "../flows/MoveFlow.mjs";
import { NotebooksFlow } from "../flows/NotebooksFlow.mjs";
import { NotebooksSpeedFlow } from "../flows/NotebooksSpeedFlow.mjs";
import { NoteWidthFlow } from "../flows/NoteWidthFlow.mjs";
import { OpeningFlow } from "../flows/OpeningFlow.mjs";
import { OutsideFileFlow } from "../flows/OutsideFileFlow.mjs";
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

// Every flow, in the order in which a run with no groups takes them.
export class Flows {
    static all() {
        const sync = new SyncFlow();
        return [
            new StartFlow(),
            new SetupFlow(),
            new WriteFlow(),
            new PasteFlow(),
            new AddFilesFlow(),
            new LinkFlow(),
            new ArtifactFlow(),
            new PictureFlow(),
            new SelectEmbedFlow(),
            new TableFlow(),
            new HtmlFlow(),
            new GraphFlow(),
            new GraphMapFlow(),
            new LineEndFlow(),
            new QuickFlow(),
            new WindowFlow(),
            new DragWindowFlow(),
            new BackgroundFlow(sync),
            new SignOutFlow(),
            new StartsFlow(),
            new CloneFlow(),
            new AddressFlow(),
            sync,
            new DeletionFlow(sync),
            new RelayFlow(sync),
            new TrashFlow(),
            new VersionsFlow(),
            new SearchFlow(),
            new PickerFlow(),
            new ScreensFlow(),
            new PinFlow(),
            new FolderLookFlow(),
            new FolderMenuFlow(),
            new CodeBlockFlow(),
            new CodeFileFlow(),
            new CoverFlow(),
            new SetFlow(),
            new SelectionFlow(),
            new TreePicksFlow(),
            new SplitDragFlow(),
            new FileOrderFlow(),
            new SplitFlow(),
            new SplitTouchFlow(),
            new MoveFlow(),
            new BrokenLinkFlow(),
            new FoliumLinkFlow(),
            new OutsideFileFlow(),
            new RelationsFlow(),
            new InfoFlow(),
            new FormatFlow(),
            new NoteWidthFlow(),
            new LengthFlow(),
            new PhoneBarFlow(),
            new ExternalContentFlow(),
            new RareStatesFlow(),
            new LostTextFlow(),
            new WhatChangedFlow(),
            new MeasureFlow(),
            new OpeningFlow(),
            new TroubleFlow(),
            new ProbeFlow(),
            new NotebooksFlow(),
            new NotebooksSpeedFlow(),
            new ReportsFlow(),
        ];
    }
}
