import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DropGuard } from "../../../js/app/files/DropGuard";
import { TreeDrag } from "../../../js/app/files/TreeDrag";

describe("drop guard", () => {
    let place: HTMLElement;
    let detach: () => void;

    const send = (type: string, types = ["Files"], relatedTarget: Element | null = null) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        const dataTransfer = { types, dropEffect: "copy" };
        Object.assign(event, { dataTransfer, relatedTarget });
        place.dispatchEvent(event);
        return { refused: event.defaultPrevented, effect: dataTransfer.dropEffect };
    };
    const dragging = () => document.documentElement.hasAttribute("data-dragging");

    beforeEach(() => {
        vi.useFakeTimers();
        place = document.body.appendChild(document.createElement("div"));
        detach = DropGuard.attach(window);
    });

    afterEach(() => {
        detach();
        place.remove();
        TreeDrag.shared.end();
        vi.useRealTimers();
    });

    it("refuses a file that no place took", () => {
        expect(send("dragover")).toEqual({ refused: true, effect: "none" });
        expect(send("drop")).toEqual({ refused: true, effect: "none" });
    });

    it("leaves a file to the place that took it", () => {
        for (const type of ["dragover", "drop"]) {
            place.addEventListener(type, (event) => event.preventDefault());
        }

        expect(send("dragover").effect).toBe("copy");
        expect(send("drop").effect).toBe("copy");
    });

    it("leaves dragged text alone", () => {
        expect(send("dragover", ["text/plain"])).toEqual({ refused: false, effect: "copy" });
        expect(send("drop", ["text/plain"])).toEqual({ refused: false, effect: "copy" });
        expect(dragging()).toBe(false);
    });

    it("does not let a picture of the page be dragged as if it was a new file", () => {
        expect(send("dragstart").refused).toBe(false);
        place.remove();
        place = document.body.appendChild(document.createElement("img"));
        expect(send("dragstart").refused).toBe(true);
    });

    it("marks the page while a file or a row is dragged", () => {
        send("dragenter");
        expect(dragging()).toBe(true);
        send("drop");
        expect(dragging()).toBe(false);

        TreeDrag.shared.start("garden", { path: "Beds", kind: "Folder" } as never);
        send("dragover", []);
        expect(dragging()).toBe(true);
        send("dragend", []);
        expect(dragging()).toBe(false);
    });

    it("takes the mark away when the drag leaves the window, not when it goes to another part", () => {
        send("dragover");
        send("dragleave", ["Files"], document.body);
        expect(dragging()).toBe(true);
        send("dragleave");
        expect(dragging()).toBe(false);
    });

    it("takes the mark away when the drag went silent", () => {
        send("dragover");
        vi.advanceTimersByTime(900);
        send("dragover");
        vi.advanceTimersByTime(900);
        expect(dragging()).toBe(true);
        vi.advanceTimersByTime(200);
        expect(dragging()).toBe(false);
    });
});
