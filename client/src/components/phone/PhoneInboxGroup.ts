import type { TreeEntry } from "../../js/bindings/TreeEntry";

export interface PhoneInboxGroup {
    label: "Today" | "Yesterday" | "Earlier";
    entries: TreeEntry[];
}
