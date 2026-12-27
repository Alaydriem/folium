import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import { Overlays } from "../../js/app/overlay/Overlays";

describe("questions", () => {
    let overlays: Overlays;
    let row: HTMLButtonElement;

    beforeEach(() => {
        overlays = new Overlays();
        render(OverlayHost, { props: { overlays } });
        row = document.body.appendChild(document.createElement("button"));
        row.focus();
    });

    afterEach(() => row.remove());

    const danger = { title: "Delete note?", body: "Text.", action: "Delete note", danger: true };

    async function escape() {
        await fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        await tick();
    }

    it("answers no on Escape and returns the focus", async () => {
        const answer = overlays.confirm.ask(danger);
        await tick();
        await escape();
        await expect(answer).resolves.toBe(false);
        expect(document.activeElement).toBe(row);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("answers no on a click outside", async () => {
        const answer = overlays.confirm.ask(danger);
        await tick();
        await fireEvent.pointerDown(document.querySelector("[data-scrim]")!);
        await fireEvent.click(document.querySelector("[data-scrim]")!);
        await expect(answer).resolves.toBe(false);
    });

    it("keeps the typed name when a selection is dragged out of the field", async () => {
        const answer = overlays.prompt.ask({ title: "Rename note", value: "A.md", action: "Go" });
        await tick();
        const scrim = document.querySelector("[data-scrim]")!;
        await fireEvent.pointerDown(screen.getByRole("textbox"));
        await fireEvent.click(scrim);
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        await fireEvent.pointerDown(scrim);
        await fireEvent.click(scrim);
        await expect(answer).resolves.toBeNull();
    });

    it("lets no menu open over a question", async () => {
        const answer = overlays.confirm.ask(danger);
        await tick();
        overlays.contextMenu.open(new MouseEvent("contextmenu"), "Note", [
            { label: "Rename", icon: "pencil" },
        ]);
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();
        await escape();
        await answer;
    });

    it("answers no when its host goes away", async () => {
        const answer = overlays.confirm.ask(danger);
        await tick();
        cleanup();
        await expect(answer).resolves.toBe(false);
    });

    it("does not put the first focus on the red button", async () => {
        const answer = overlays.confirm.ask(danger);
        await tick();
        expect(screen.getByRole("alertdialog")).toContainElement(
            document.activeElement as HTMLElement,
        );
        expect(document.activeElement).toHaveTextContent("Cancel");
        await fireEvent.click(screen.getByRole("button", { name: "Delete note" }));
        await expect(answer).resolves.toBe(true);
    });

    it("holds Tab inside the dialog", async () => {
        const answer = overlays.confirm.ask(danger);
        await tick();
        const last = screen.getByRole("button", { name: "Delete note" });
        last.focus();
        await fireEvent.keyDown(last, { key: "Tab" });
        expect(document.activeElement).toHaveTextContent("Cancel");
        await fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
        expect(document.activeElement).toBe(last);
        await escape();
        await answer;
    });

    it("selects the name without its extension and gives the new name", async () => {
        const answer = overlays.prompt.ask({
            title: "Rename note",
            value: "Sample.md",
            action: "Rename note",
        });
        await tick();
        const input = screen.getByRole<HTMLInputElement>("textbox");
        expect(document.activeElement).toBe(input);
        expect([input.selectionStart, input.selectionEnd]).toEqual([0, 6]);
        await fireEvent.input(input, { target: { value: "Other.md" } });
        await fireEvent.submit(input.closest("form")!);
        await expect(answer).resolves.toBe("Other.md");
    });

    it("gives null when the prompt is left", async () => {
        const answer = overlays.prompt.ask({ title: "New folder", value: "", action: "Add" });
        await tick();
        await escape();
        await expect(answer).resolves.toBeNull();
    });

    it("keeps one question at a time", async () => {
        const first = overlays.confirm.ask(danger);
        const second = overlays.confirm.ask({ ...danger, title: "Second?" });
        await expect(first).resolves.toBe(false);
        await tick();
        expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
        await escape();
        await second;
    });

    it("opens a question from a menu item and returns the focus to the row", async () => {
        let answer: Promise<boolean> | null = null;
        const event = new MouseEvent("contextmenu", { cancelable: true });
        overlays.contextMenu.open(event, "Note", [
            {
                label: "Delete",
                icon: "trash",
                danger: true,
                pick: () => (answer = overlays.confirm.ask(danger)),
            },
        ]);
        await tick();
        await fireEvent.click(screen.getByRole("menuitem"));
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();
        expect(screen.getByRole("alertdialog")).toBeInTheDocument();
        await escape();
        await expect(answer).resolves.toBe(false);
        expect(document.activeElement).toBe(row);
    });
});
