import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FileTree from "../../components/shell/FileTree.svelte";
import AppShell from "../../components/shell/AppShell.svelte";
import { DropGuard } from "../../js/app/files/DropGuard";
import { DroppedFiles } from "../../js/app/files/DroppedFiles";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { FakeDrop } from "../app/files/fake_drop";
import { FakeApi } from "../fake_api";
import { FakeNotes } from "../fake_notes";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("files for the file tree", () => {
    let world: World;

    const row = (name: string) => screen.getByRole("treeitem", { name });
    const list = () => screen.getByRole("tree", { name: /^Files/ });
    const show = async () => {
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        return render(FileTree, { props: { services: world.services, repoId: REPO } });
    };
    const paths = async () => (await world.api.listTree(REPO)).map((entry) => entry.path);
    const leaf = () => new FakeDrop(FakeDrop.file("leaf.png")).data;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Alpha/one.md", "");
        world.api.changeOnDisk(REPO, "Zulu.md", "");
    });

    afterEach(() => {
        TreeDrag.shared.end();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("adds a file to the folder that it is dropped on, and shows the new row", async () => {
        await show();
        expect(row("Alpha")).toHaveAttribute("aria-expanded", "false");

        await fireEvent.drop(row("Alpha"), { dataTransfer: leaf() });

        await waitFor(() => expect(row("leaf.png")).toHaveFocus());
        expect(row("Alpha")).toHaveAttribute("aria-expanded", "true");
        expect(await paths()).toContain("Alpha/leaf.png");
    });

    it("adds a file to the folder of the file that it is dropped on", async () => {
        world.services.tree.toggle(REPO, "Alpha", true);
        await show();

        await fireEvent.drop(row("one"), { dataTransfer: leaf() });

        await waitFor(async () => expect(await paths()).toContain("Alpha/leaf.png"));
        expect(await paths()).not.toContain("leaf.png");
    });

    it("adds a file at the top when it is dropped below the rows", async () => {
        await show();

        await fireEvent.drop(list(), { dataTransfer: leaf() });

        await waitFor(async () => expect(await paths()).toContain("leaf.png"));
    });

    it("brings a dropped folder in as one row", async () => {
        await show();
        const site = FakeDrop.folder("Site", [FakeDrop.file("index.html")]);

        await fireEvent.drop(row("Alpha"), { dataTransfer: new FakeDrop(site).data });

        await waitFor(() => expect(row("Site")).toHaveFocus());
        expect(await paths()).toContain("Alpha/Site/index.html");
    });

    it("leaves the focus with the person who types somewhere else", async () => {
        await show();
        const field = document.body.appendChild(document.createElement("input"));
        field.focus();

        await fireEvent.drop(row("Alpha"), { dataTransfer: leaf() });

        await waitFor(() => expect(row("leaf.png")).toBeInTheDocument());
        expect(field).toHaveFocus();
        field.remove();
    });

    it("lights up a folder for a file, and nothing for text", async () => {
        await show();
        const text = { types: ["text/plain"], getData: () => "words" };

        await fireEvent.dragOver(row("Alpha"), { dataTransfer: text });
        expect(row("Alpha")).not.toHaveAttribute("data-drop-target");
        expect(list()).not.toHaveAttribute("data-drop-target");

        await fireEvent.dragOver(row("Alpha"), { dataTransfer: leaf() });
        expect(row("Alpha")).toHaveAttribute("data-drop-target");
        await fireEvent.dragLeave(row("Alpha"));
        expect(row("Alpha")).not.toHaveAttribute("data-drop-target");
    });

    it("goes dark when the drag ends and no event tells the list", async () => {
        await show();
        const detach = DropGuard.attach(window);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const { data } = new FakeDrop(FakeDrop.file("leaf.png"));
        row("Alpha").dispatchEvent(
            Object.assign(new Event("dragover", { bubbles: true, cancelable: true }), {
                dataTransfer: data,
            }),
        );
        await tick();
        expect(row("Alpha")).toHaveAttribute("data-drop-target");

        vi.advanceTimersByTime(1000);
        await tick();

        expect(row("Alpha")).not.toHaveAttribute("data-drop-target");
        detach();
    });

    it("moves a dragged row and makes no copy, and lights up no place where it is already", async () => {
        const add = vi.spyOn(world.api, "addFile");
        await show();
        const dataTransfer = { types: [TreeDrag.TYPE], setData: () => {}, getData: () => "" };
        await fireEvent.dragStart(row("Zulu"), { dataTransfer });

        await fireEvent.dragOver(list(), { dataTransfer });
        expect(list()).not.toHaveAttribute("data-drop-target");
        await fireEvent.dragOver(row("Alpha"), { dataTransfer });
        expect(row("Alpha")).toHaveAttribute("data-drop-target");
        await fireEvent.drop(row("Alpha"), { dataTransfer });

        await waitFor(async () => expect(await paths()).toContain("Alpha/Zulu.md"));
        expect(await paths()).not.toContain("Zulu.md");
        expect(add).not.toHaveBeenCalled();
    });

    it("pastes a file into the folder that has the focus", async () => {
        await show();
        row("Alpha").focus();

        await fireEvent.paste(row("Alpha"), { clipboardData: leaf() });

        await waitFor(async () => expect(await paths()).toContain("Alpha/leaf.png"));
    });

    it("names a pasted screenshot after its time", async () => {
        await show();
        vi.useFakeTimers({ now: new Date(2026, 0, 15, 9, 0, 0), toFake: ["Date"] });

        await fireEvent.paste(row("Alpha"), {
            clipboardData: new FakeDrop(FakeDrop.file("image.png")).data,
        });

        await waitFor(async () =>
            expect(await paths()).toContain("Alpha/Screenshot 2026-01-15 09.00.00.png"),
        );
    });

    const ways = [
        {
            way: "drop",
            send: (at: HTMLElement) => fireEvent.drop(at, { dataTransfer: leaf() }),
        },
        {
            way: "paste",
            send: (at: HTMLElement) => fireEvent.paste(at, { clipboardData: leaf() }),
        },
    ];
    for (const { way, send } of ways) {
        it(`keeps the repo of a ${way} when another repo is opened during the read`, async () => {
            const other = await world.api.addRepo({
                kind: "Open",
                root: "C:/samples/work",
                sync: false,
                make: false,
            });
            await world.services.repos.start();
            await world.services.repos.select(REPO);
            render(AppShell, { props: { services: world.services } });
            await screen.findByRole("treeitem", { name: "Alpha" });
            const read = DroppedFiles.read.bind(DroppedFiles);
            let release!: () => void;
            const held = new Promise<void>((done) => (release = done));
            vi.spyOn(DroppedFiles, "read").mockImplementation(async (data) => {
                const files = await read(data);
                await held;
                return files;
            });

            await send(row("Alpha"));
            await world.services.opened.toggle(REPO, false);
            await world.services.opened.toggle(other.id, true);
            expect(await screen.findByText("This notebook has no files yet.")).toBeInTheDocument();
            release();

            await waitFor(async () => expect(await paths()).toContain("Alpha/leaf.png"));
            expect(await world.api.listTree(other.id)).toEqual([]);
        });
    }

    it("takes a drop in a repo with no files", async () => {
        for (const path of await paths()) {
            if (/\.\w+$/.test(path)) await world.api.deleteEntry(REPO, path);
        }
        // The list does not show this one, but its folder.
        await world.api.deleteEntry(REPO, FakeNotes.IMAGE_PATH);
        expect(await paths()).toEqual([]);
        render(AppShell, { props: { services: world.services } });
        expect(await screen.findByText("This notebook has no files yet.")).toBeInTheDocument();

        await fireEvent.drop(list(), { dataTransfer: leaf() });

        await waitFor(() => expect(row("leaf.png")).toBeInTheDocument());
    });
});
