import type { Attachment } from "svelte/attachments";
import type { ComponentProps } from "svelte";
import type RepoTile from "../look/parts/RepoTile.svelte";
import type { RowMark } from "../shell/RowMark";

// The line of the folder or the notebook in view, which a tap closes.
export interface PhoneLine {
    key: string;
    name: string;
    detail: string;
    // A notebook has its tile, a folder its mark.
    tile?: ComponentProps<typeof RepoTile>;
    mark?: RowMark;
    menu: Attachment<HTMLElement>;
    onclose: () => void;
}
