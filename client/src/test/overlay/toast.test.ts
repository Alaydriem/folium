import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toast } from "../../js/app/overlay/Toast";

describe("toast", () => {
    let toast: Toast;
    let host: HTMLDivElement;

    beforeEach(() => {
        vi.useFakeTimers();
        host = document.body.appendChild(document.createElement("div"));
        toast = new Toast(() => host);
    });

    afterEach(() => {
        toast.destroy();
        host.remove();
        vi.useRealTimers();
    });

    const shown = () => host.querySelector(".folium-toast")!;

    it("goes away by itself", () => {
        toast.show("Moved");
        vi.advanceTimersByTime(Toast.DURATION);
        expect(shown()).not.toHaveClass("is-on");
    });

    it("stays long enough to read a message that is told", () => {
        toast.tell("Read me");
        vi.advanceTimersByTime(Toast.ACTION_DURATION - 1);
        expect(shown()).toHaveClass("is-on");
        vi.advanceTimersByTime(1);
        expect(shown()).not.toHaveClass("is-on");
    });

    it("stays longer with an action, runs it once and hides", () => {
        const run = vi.fn();
        toast.show("Deleted", { label: "Undo", run });
        vi.advanceTimersByTime(Toast.DURATION);
        expect(shown()).toHaveClass("is-on");
        const button = shown().querySelector("button")!;
        expect(button).toHaveTextContent("Undo");
        button.click();
        expect(run).toHaveBeenCalledOnce();
        expect(shown()).not.toHaveClass("is-on");
        expect(shown().querySelector("button")).toBeNull();
    });

    it("drops the action when it hides and for the next message", () => {
        toast.show("Deleted", { label: "Undo", run: vi.fn() });
        vi.advanceTimersByTime(Toast.ACTION_DURATION);
        expect(shown().querySelector("button")).toBeNull();
        toast.show("Deleted", { label: "Undo", run: vi.fn() });
        toast.show("Moved");
        expect(shown().querySelector("button")).toBeNull();
        expect(shown()).toHaveTextContent("Moved");
    });
});
