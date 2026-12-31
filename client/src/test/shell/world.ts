import { ShellServices } from "../../components/shell/ShellServices";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { FakeWindow } from "./window_fake";

/** The shell over a fake api, with nothing left in the store by an earlier test. */
export class World {
    readonly api: FakeApi;
    readonly window = new FakeWindow();
    readonly services: ShellServices;

    // With the `api` of an earlier world, this one is the same machine after a restart.
    constructor(mobile = false, mac = false, openWith = !mobile, api = new FakeApi()) {
        this.api = api;
        this.services = new ShellServices(this.api, this.api.events, this.window, {
            mac,
            mobile,
            openWith,
            windows: !mobile && !mac,
        });
    }

    static async clear(): Promise<void> {
        const store = await AppStore.load();
        const keys = [
            "tabs",
            "sidebar",
            "sidebar_width",
            "repo",
            "open_repos",
            "hidden_repos",
            "tree-open",
            "other-files-shown",
            "move-folders",
            "notices_asked",
            "author_step",
            "told_background",
            "lost_text",
        ];
        for (const key of keys) await store.delete(key);
    }

    note(path: string) {
        return { kind: "note" as const, repoId: FakeApi.REPO_ID, path };
    }
}
