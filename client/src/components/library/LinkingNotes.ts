import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { Api } from "../../js/app/services/Api";

/** The notes that embed or link to a file. */
export class LinkingNotes {
    static async of(api: Api, repoId: string, path: string): Promise<string[]> {
        try {
            const links = await api.noteLinks(repoId, path);
            return [...new Set(links.incoming.map((link) => link.from_path))];
        } catch {
            await warn("the links to a file were not read", { repo_id: repoId });
            return [];
        }
    }
}
