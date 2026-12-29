import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncState } from "../../js/bindings";
import { TabState } from "../../components/shell/TabState";
import { World } from "../shell/world";

const asking = (count: number): SyncState => ({
    kind: "NeedsYou",
    deletions: { incoming: false, count, still_on_disk: 0, folders: [], rule: null },
    conflicts: [],
    author_missing: false,
});

async function open() {
    await World.clear();
    const world = new World();
    await world.services.repos.start();
    const kinds = () => get(world.services.tabs.state).tabs.map((t) => TabState.target(t)?.kind);
    const send = async (state: SyncState) => {
        world.api.setSyncState("sample", state);
        await new Promise((done) => setTimeout(done, 0));
    };
    const close = async () => {
        await world.services.tabs.close(get(world.services.tabs.state).activeId!);
    };
    return { world, kinds, send, close };
}

describe("a deletion question", () => {
    let field: HTMLTextAreaElement;
    beforeEach(() => void (field = document.body.appendChild(document.createElement("textarea"))));
    afterEach(() => field.remove());

    it("opens the Sync tab one time, also after other syncs ran", async () => {
        const { kinds, send, close } = await open();
        await send(asking(25));
        await vi.waitFor(() => expect(kinds()).toEqual(["sync"]));
        await close();
        await send({ kind: "Running" });
        await send(asking(25));
        await send({ kind: "Offline", at_ms: null, unsent: 0 });
        await send(asking(25));
        expect(kinds()).toEqual([]);
    });

    it("opens it again for a new question", async () => {
        const { kinds, send, close } = await open();
        await send(asking(25));
        await vi.waitFor(() => expect(kinds()).toEqual(["sync"]));
        await close();
        await send({ kind: "Idle", at_ms: 1, local: false });
        await send(asking(25));
        await vi.waitFor(() => expect(kinds()).toEqual(["sync"]));
    });

    it("opens nothing while the person types, then or later", async () => {
        const { kinds, send } = await open();
        field.focus();
        await send(asking(25));
        field.blur();
        await send(asking(25));
        expect(kinds()).toEqual([]);
    });

    it("opens nothing for a note that changed in two places", async () => {
        const { kinds, send } = await open();
        await send({ kind: "NeedsYou", deletions: null, conflicts: [], author_missing: true });
        expect(kinds()).toEqual([]);
    });
});
