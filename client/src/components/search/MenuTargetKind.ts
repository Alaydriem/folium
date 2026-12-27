import type { TreeEntry } from "../../js/bindings";

// What a menu is for. A "file" is an artifact, a picture or a PDF file.
export type MenuTargetKind =
    | { kind: "note" | "folder" | "file"; repoId: string; entry: TreeEntry }
    | { kind: "repo"; repoId: string }
    | { kind: "tab"; tabId: string };
