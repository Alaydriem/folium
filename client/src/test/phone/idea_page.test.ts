import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { PhoneIdeaDraft } from "../../components/phone/PhoneIdeaDraft";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

describe("phone idea page", () => {
    let world: World;
    let phone: PhoneShell;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        phone = new PhoneShell(world.services);
    });

    const place = () => get(phone.state).place.view;
    const question = () => get(world.services.overlays.store.question);

    const show = async () => {
        await world.services.repos.start();
        phone.idea();
        render(Harness, { props: { services: world.services, phone } });
    };

    const type = async (text: string) => {
        const field = screen.getByRole("textbox", { name: "Idea" });
        field.innerText = text;
        await fireEvent.input(field);
    };

    // Picks a repo of the list in the foot of the page.
    const pick = async (from: string, to: string) => {
        await fireEvent.click(screen.getByRole("button", { name: new RegExp(from) }));
        const entries = get(world.services.overlays.store.menu)!.entries;
        const entry = entries.find(
            (item) => typeof item === "object" && "label" in item && item.label === to,
        );
        (entry as unknown as { pick: () => void }).pick();
    };

    const addShed = async () => {
        await world.api.addRepo({ kind: "New", root: "C:/samples/Shed" });
    };

    it("writes a link to a picture that starts at the idea", async () => {
        // The page of a test has no editing commands of its own.
        const add = vi.fn();
        const before = Object.getOwnPropertyDescriptor(document, "execCommand");
        Object.defineProperty(document, "execCommand", { value: add, configurable: true });
        onTestFinished(() => {
            if (before) Object.defineProperty(document, "execCommand", before);
            else delete (document as { execCommand?: unknown }).execCommand;
        });
        await show();
        await type("Peas");
        const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
        const file = new File(["x"], "leaf.png", { type: "image/png" });
        Object.defineProperty(input, "files", { value: [file] });

        await fireEvent.change(input);

        await waitFor(() => expect(add).toHaveBeenCalled());
        expect(add.mock.calls[0][2]).toMatch(/^!\[leaf\]\(\.attachments\/[^/)]+\.md\/leaf\.png\)$/);
    });

    it("keeps the page and asks when back finds that the idea is not saved", async () => {
        vi.spyOn(world.api, "createIdea").mockRejectedValue(new Error("disk full"));
        await show();
        await type("Plant more basil");

        const back = phone.back();
        await waitFor(() => expect(question()).not.toBeNull());
        expect(question()!.body).toBe("This idea was not saved.");
        question()!.answer(false, "");
        await back;

        expect(place()).toBe("idea");
        expect(screen.getByRole("alert")).toHaveTextContent("This idea was not saved: disk full");
    });

    it("leaves an idea that is not saved when the person asks for that", async () => {
        const create = vi.spyOn(world.api, "createIdea").mockRejectedValue(new Error("disk full"));
        await show();
        await type("Plant more basil");

        await fireEvent.click(screen.getByRole("button", { name: "Close" }));
        await waitFor(() => expect(question()).not.toBeNull());
        question()!.answer(true, "");

        await waitFor(() => expect(place()).toBe("files"));
        expect(create).toHaveBeenCalled();
    });

    it("saves an idea only in the repo that is chosen within the save wait", async () => {
        await addShed();
        const create = vi.spyOn(world.api, "createIdea");
        await show();
        await type("Oil the shears");
        await pick("Sample notes", "Shed");

        await new Promise((done) => setTimeout(done, PhoneIdeaDraft.DELAY + 200));

        expect(create.mock.calls.map(([repoId]) => repoId)).toEqual(["repo-2"]);
    });

    it("takes away a file that was made while the repo was changed", async () => {
        await addShed();
        const make = world.api.createIdea.bind(world.api);
        let release = () => {};
        const held = new Promise<void>((done) => (release = done));
        const create = vi.spyOn(world.api, "createIdea").mockImplementation(async (repo, text) => {
            if (repo === FakeApi.REPO_ID) await held;
            return make(repo, text);
        });
        const remove = vi.spyOn(world.api, "deleteEntry");
        await show();
        await type("Oil the shears");
        await waitFor(() => expect(create).toHaveBeenCalled(), { timeout: 3000 });

        await pick("Sample notes", "Shed");
        release();

        const first = await create.mock.results[0].value;
        await waitFor(() => expect(remove).toHaveBeenCalledWith(FakeApi.REPO_ID, first.path));
    });

    describe("a link", () => {
        const field = () => screen.getByRole("textbox", { name: "Idea" });
        const inserted = vi.fn();

        beforeEach(() => {
            inserted.mockReset();
            const before = Object.getOwnPropertyDescriptor(document, "execCommand");
            Object.defineProperty(document, "execCommand", {
                value: (_: string, __: boolean, text: string) => {
                    const range = window.getSelection()!.getRangeAt(0);
                    inserted(text, range.startOffset);
                },
                configurable: true,
            });
            onTestFinished(() => {
                if (before) Object.defineProperty(document, "execCommand", before);
                else delete (document as { execCommand?: unknown }).execCommand;
            });
        });

        // Puts the cursor in the middle of the idea, opens the picker, and loses the cursor as a
        // browser does when the focus moves away.
        async function ask(choose: () => Promise<void> = async () => {}): Promise<void> {
            world.api.changeOnDisk(FakeApi.REPO_ID, "Thyme.md", "A low herb.");
            await show();
            await type("Sow thyme");
            field().focus();
            window.getSelection()!.collapse(field().firstChild ?? field(), 4);
            await fireEvent(document, new Event("selectionchange"));
            await choose();
            await fireEvent.click(screen.getByRole("button", { name: "Link to another note" }));
            await screen.findByRole("dialog", { name: "Search" });
            window.getSelection()!.removeAllRanges();
        }

        const words = (value: string) =>
            fireEvent.input(document.querySelector('[aria-label="Search"] input')!, {
                target: { value },
            });

        it("goes where the cursor was", async () => {
            await ask();
            await words("thyme");
            await fireEvent.click(await screen.findByRole("option", { name: /^Thyme/ }));
            expect(inserted).toHaveBeenCalledWith("[[Thyme]]", 4);
        });

        it("to a new note is written when the note is made", async () => {
            const create = vi.spyOn(world.api, "createNote");
            await ask();
            await words("Sage");
            await fireEvent.click(screen.getByRole("button", { name: /New note/ }));
            await waitFor(() => expect(inserted).toHaveBeenCalledWith("[[Sage]]", 4));
            expect(create).toHaveBeenCalledWith(FakeApi.REPO_ID, expect.anything(), "Sage");
        });

        // Chooses the word after the cursor before the picker opens.
        async function chooseWord(): Promise<void> {
            const at = field().firstChild!;
            window.getSelection()!.setBaseAndExtent(at, 4, at, 9);
            await fireEvent(document, new Event("selectionchange"));
        }

        it("keeps the chosen word as its words", async () => {
            await ask(chooseWord);
            await words("thyme");
            await fireEvent.click(await screen.findByRole("option", { name: /^Thyme/ }));
            expect(inserted).toHaveBeenCalledWith("[[Thyme|thyme]]", 4);
        });

        it("keeps the chosen word in the link to a new note", async () => {
            await ask(chooseWord);
            await words("Sage");
            await fireEvent.click(screen.getByRole("button", { name: /New note/ }));
            await waitFor(() => expect(inserted).toHaveBeenCalledWith("[[Sage|thyme]]", 4));
        });

        it("to a new note opens that note, also with its name at the top", async () => {
            world.api.changeOnDisk(FakeApi.REPO_ID, "Sage.md", "At the top.");
            await ask();
            await words("Sage");
            await fireEvent.click(screen.getByRole("button", { name: /New note/ }));
            await waitFor(() => expect(inserted).toHaveBeenCalled());
            expect(inserted.mock.calls[0][0]).toMatch(/^\[\[.+\/Sage\]\]$/);
        });

        it("that is not taken leaves the cursor where it was, after Back", async () => {
            await ask();
            await phone.back();
            const selection = window.getSelection()!;
            expect([selection.rangeCount, selection.anchorOffset]).toEqual([1, 4]);
            expect(inserted).not.toHaveBeenCalled();
        });
    });
});
