import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LongPress } from "../../js/app/overlay/LongPress";
import { Pointer } from "./pointer";

describe("long press", () => {
    let row: HTMLButtonElement;
    let pressed: ReturnType<typeof vi.fn<(event: PointerEvent) => void>>;
    let press: LongPress;

    beforeEach(() => {
        vi.useFakeTimers();
        row = document.body.appendChild(document.createElement("button"));
        pressed = vi.fn<(event: PointerEvent) => void>();
        press = new LongPress(row, pressed);
    });

    afterEach(() => {
        press.destroy();
        row.remove();
        vi.useRealTimers();
    });

    it("fires at 500 ms and swallows the click that follows", () => {
        const click = vi.fn();
        row.addEventListener("click", click);
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        vi.advanceTimersByTime(499);
        expect(pressed).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(pressed).toHaveBeenCalledOnce();
        row.dispatchEvent(Pointer.event("pointerup", 10, 10));
        row.dispatchEvent(Pointer.click());
        expect(click).not.toHaveBeenCalled();
        row.dispatchEvent(Pointer.click());
        expect(click).toHaveBeenCalledOnce();
    });

    // A webview sends the click of a lifted finger to whatever now lies under it.
    it("swallows that click when it lands on what the press opened", () => {
        const click = vi.fn();
        const opened = document.body.appendChild(document.createElement("div"));
        opened.addEventListener("click", click);
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        vi.advanceTimersByTime(500);
        row.dispatchEvent(Pointer.event("pointerup", 10, 10));
        opened.dispatchEvent(Pointer.click());
        opened.remove();
        expect(click).not.toHaveBeenCalled();
    });

    // A list can be rebuilt while the finger is still down.
    it("still swallows the click when the row goes away before the finger lifts", () => {
        const click = vi.fn();
        const opened = document.body.appendChild(document.createElement("div"));
        opened.addEventListener("click", click);
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        vi.advanceTimersByTime(500);
        press.destroy();
        opened.dispatchEvent(Pointer.click());
        opened.remove();
        expect(click).not.toHaveBeenCalled();
    });

    it("cancels after 10 px of movement", () => {
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        row.dispatchEvent(Pointer.event("pointermove", 10, 18));
        row.dispatchEvent(Pointer.event("pointermove", 10, 21));
        vi.advanceTimersByTime(600);
        expect(pressed).not.toHaveBeenCalled();
    });

    it("ignores the mouse and a lifted finger", () => {
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10, { pointerType: "mouse" }));
        vi.advanceTimersByTime(600);
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        row.dispatchEvent(Pointer.event("pointerup", 10, 10));
        vi.advanceTimersByTime(600);
        expect(pressed).not.toHaveBeenCalled();
    });

    it("keeps the text of the row from being selected while a finger is on it", () => {
        const select = () => row.style.getPropertyValue("user-select");
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10, { pointerType: "mouse" }));
        expect(select()).toBe("");
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        expect(select()).toBe("none");
        vi.advanceTimersByTime(500);
        expect(select()).toBe("none");
        row.dispatchEvent(Pointer.event("pointerup", 10, 10));
        expect(select()).toBe("");
    });

    it("leaves no listener after destroy", () => {
        press.destroy();
        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        vi.advanceTimersByTime(600);
        expect(pressed).not.toHaveBeenCalled();
    });

    describe("for a row that lifts", () => {
        const step = () => vi.fn<(event?: PointerEvent) => void>();
        let lift: Record<"start" | "move" | "drop" | "cancel", ReturnType<typeof step>>;
        const send = (type: string, x: number, y: number) =>
            row.dispatchEvent(Pointer.event(type, x, y));
        const touch = (type: string) => {
            const event = new Event(type, { bubbles: true, cancelable: true });
            row.dispatchEvent(event);
            return event.defaultPrevented;
        };

        beforeEach(() => {
            press.destroy();
            lift = { start: step(), move: step(), drop: step(), cancel: step() };
            press = new LongPress(row, pressed, lift);
        });

        it("lifts at 500 ms, with a short vibration, and presses when the finger leaves", () => {
            const vibrate = vi.fn();
            Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
            send("pointerdown", 10, 10);
            vi.advanceTimersByTime(500);
            expect(lift.start).toHaveBeenCalledOnce();
            expect(vibrate).toHaveBeenCalledWith(10);
            send("pointermove", 10, 19);
            expect(pressed).not.toHaveBeenCalled();
            send("pointerup", 10, 19);
            expect(pressed).toHaveBeenCalledOnce();
            expect(lift.cancel).toHaveBeenCalledOnce();
            expect(lift.move).not.toHaveBeenCalled();
            expect(lift.drop).not.toHaveBeenCalled();
        });

        it("drags after 10 px, and presses nothing", () => {
            const click = vi.fn();
            row.addEventListener("click", click);
            send("pointerdown", 10, 10);
            vi.advanceTimersByTime(500);
            send("pointermove", 10, 40);
            send("pointermove", 10, 12);
            send("pointerup", 10, 12);
            row.dispatchEvent(Pointer.click());
            expect(lift.move).toHaveBeenCalledTimes(2);
            expect(lift.drop).toHaveBeenCalledOnce();
            expect(pressed).not.toHaveBeenCalled();
            expect(click).not.toHaveBeenCalled();
        });

        it("puts the row back on a cancel, and when the row goes away", () => {
            send("pointerdown", 10, 10);
            vi.advanceTimersByTime(500);
            send("pointercancel", 10, 10);
            expect(lift.cancel).toHaveBeenCalledOnce();
            send("pointerup", 10, 10);
            expect(pressed).not.toHaveBeenCalled();

            send("pointerdown", 10, 10);
            vi.advanceTimersByTime(500);
            press.destroy();
            expect(lift.cancel).toHaveBeenCalledTimes(2);
        });

        it("keeps the page still only after the lift", () => {
            send("pointerdown", 10, 10);
            expect(touch("touchmove")).toBe(false);
            vi.advanceTimersByTime(500);
            expect(touch("touchmove")).toBe(true);
            send("pointerup", 10, 10);
            expect(touch("touchend")).toBe(true);
            expect(touch("touchmove")).toBe(false);
        });
    });
});
