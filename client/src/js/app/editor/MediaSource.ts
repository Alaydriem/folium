import type { Api } from "../services/Api";
import { EmbedLine } from "./EmbedLine";
import type { LinkCache } from "./LinkCache";
import type { RemoteImages } from "./RemoteImages";

/** The address at which the page can show what an embed names. */
export class MediaSource {
    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly links: LinkCache,
        private readonly remote: RemoteImages,
    ) {}

    async url(target: string): Promise<string> {
        if (EmbedLine.REMOTE.test(target)) return this.remote.load(this.repoId, target);
        return this.api.fileUrl(this.repoId, await this.path(target));
    }

    async path(target: string): Promise<string> {
        const found = await this.links.resolve(target);
        if (!found.path) throw new Error("no such file");
        return found.path;
    }
}
