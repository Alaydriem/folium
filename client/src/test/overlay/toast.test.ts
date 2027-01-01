import userEvent from "@testing-library/user-event";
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

    // A focus that leaves a text can move the message before the press is let go.
    it("leaves the focus where it is when its button is pressed, and takes the keys", async () => {
        vi.useRealTimers();
        const user = userEvent.setup();
        const field = host.appendChild(document.createElement("input"));
        const run = vi.fn();
        field.focus();

        toast.show("Brought back", { label: "Undo", run });
        await user.click(shown().querySelector("button")!);
        expect(run).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(field);

        toast.show("Brought back", { label: "Undo", run });
        await user.tab();
        expect(document.activeElement).toBe(shown().querySelector("button"));
        await user.keyboard("{Enter}");
        expect(run).toHaveBeenCalledTimes(2);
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
