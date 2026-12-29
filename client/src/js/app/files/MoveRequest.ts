import type { HeldSelection } from "../../../components/library/HeldSelection";
import type { TreeEntry } from "../../bindings";

/** What a "Move to" wants moved, and who wants to hear how it ended. */
export interface MoveRequest {
    repoId: string;
    entries: TreeEntry[];
    // Given for the picked cards of a library, which can change while the window is open.
    held?: HeldSelection;
    // Called once: true when something moved, false when nothing did or the window was closed.
    done?: (moved: boolean) => void;
}
