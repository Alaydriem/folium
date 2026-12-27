import type { Api } from "../services/Api";

/** The address of the cover of a note. It loads the same way as a picture in a note. */
export class NoteCover {
    // Null when the note has no cover, or its file is gone.
    static async address(
        api: Api,
        repoId: string,
        cover: string | null,
        files: ReadonlySet<string>,
    ): Promise<string | null> {
        if (!cover || !files.has(cover)) return null;
        try {
            return await api.fileUrl(repoId, cover);
        } catch {
            return null;
        }
    }
}
