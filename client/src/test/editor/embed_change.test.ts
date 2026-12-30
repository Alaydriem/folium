import { waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import { FakeApi } from "../fake_api";
import { mockInvoke } from "../tauri";
import { OpenNote } from "./open";

const TEXT = "Mint\n[[Bed plan.html]]\n[[Shed/Tool list.html]]\nHose\n";

const pages = () => [...document.body.querySelectorAll<HTMLElement>(".cm-page")];
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

// The screen of a tab that is not shown is marked as hidden.
function screen(): { tab: HTMLElement; layer: HTMLElement } {
    const tab = document.body.appendChild(document.createElement("div"));
    return { tab, layer: tab.appendChild(document.createElement("div")) };
}

async function open(layer?: HTMLElement): Promise<OpenNote> {
    mockInvoke({
        artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
        artifact_storage_all: () => ({}),
    });
    const api = new FakeApi();
    api.changeOnDisk(FakeApi.REPO_ID, "Bed plan.html", "<p>Mint</p>");
    api.changeOnDisk(FakeApi.REPO_ID, "Shed/Tool list.html", "<p>Rake</p>");
    const note = await OpenNote.with(TEXT, layer ? { layer } : {}, api);
    if (!layer?.closest("[hidden]")) await waitFor(() => expect(pages()).toHaveLength(2));
    await settled();
    return note;
}

describe("a page inside a note", () => {
    afterEach(() => OpenNote.closeAll());

    it.each(["Bed plan.html", "plan.css"])(
        "loads again after %s is saved, and no other page does",
        async (path) => {
            const note = await open();
            note.select(2);
            const [bed, tools] = pages();

            await note.editor.changedOnDisk([path], "Saved");

            await waitFor(() => expect(bed.isConnected).toBe(false));
            await waitFor(() => expect(pages()).toHaveLength(2));
            // A style file at the top of the notebook is beside one of the two pages only.
            expect(tools.isConnected).toBe(true);
            expect(note.text()).toBe(TEXT);
            expect(note.editor.view.state.selection.main.head).toBe(2);
        },
    );

    it("stays when a note is saved", async () => {
        const note = await open();
        const before = pages();

        await note.editor.changedOnDisk([OpenNote.PATH], "Saved");
        await settled();

        expect(pages()).toEqual(before);
    });

    it("is made new only when the note shows, after a change while it was hidden", async () => {
        const { tab, layer } = screen();
        const note = await open(layer);
        const [bed, tools] = pages();
        tab.hidden = true;

        await note.editor.changedOnDisk(["Bed plan.html"], "Saved");
        await settled();
        expect(bed.isConnected).toBe(false);
        expect(pages()).toEqual([tools]);

        tab.hidden = false;
        note.editor.measure();

        await waitFor(() => expect(pages()).toHaveLength(2));
        expect(pages()).not.toContain(bed);
    });

    it("is not made for a note that opens hidden, until it shows", async () => {
        const { tab, layer } = screen();
        tab.hidden = true;
        const note = await open(layer);
        expect(pages()).toHaveLength(0);

        tab.hidden = false;
        note.editor.measure();

        await waitFor(() => expect(pages()).toHaveLength(2));
    });
});
