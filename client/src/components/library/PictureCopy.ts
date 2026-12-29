import type { ArtifactItem } from "../../js/bindings";

/** Whether a card shows a small copy of a picture file, which holds the whole picture. */
export class PictureCopy {
    static of(item: ArtifactItem | undefined): boolean {
        return item?.kind === "Image" && !!item.preview?.includes("/preview/");
    }
}
