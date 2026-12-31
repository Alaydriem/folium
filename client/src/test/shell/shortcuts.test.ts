import { describe, expect, it, vi } from "vitest";
import { Shortcuts } from "../../js/app/Shortcuts";

const actions = () => ({
    close: vi.fn(),
    reopen: vi.fn(),
    blank: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    search: vi.fn(),
});

const press = (key: string, extra: KeyboardEventInit = {}) =>
    new KeyboardEvent("keydown", { key, cancelable: true, ...extra });

describe("shortcuts", () => {
    it("uses Ctrl on Windows and Cmd on macOS", () => {
        const windows = actions();
        const mac = actions();
        new Shortcuts(false, windows).handle(press("T", { ctrlKey: true, shiftKey: true }));
        new Shortcuts(true, mac).handle(press("t", { metaKey: true, shiftKey: true }));
        new Shortcuts(true, mac).handle(press("w", { ctrlKey: true }));
        expect(windows.reopen).toHaveBeenCalledOnce();
        expect(mac.reopen).toHaveBeenCalledOnce();
        expect(mac.close).not.toHaveBeenCalled();
    });

    it("opens search with both of its keys and takes them from the browser", () => {
        const done = actions();
        const shortcuts = new Shortcuts(false, done);
        const print = press("p", { ctrlKey: true });
        shortcuts.handle(print);
        shortcuts.handle(press("F", { ctrlKey: true, shiftKey: true }));
        expect(done.search).toHaveBeenCalledTimes(2);
        expect(print.defaultPrevented).toBe(true);
    });

    it("leaves a key that something else took", () => {
        const done = actions();
        const event = press("ArrowLeft", { altKey: true });
        event.preventDefault();
        new Shortcuts(false, done).handle(event);
        expect(done.back).not.toHaveBeenCalled();
    });

    it("goes back and forward with the side buttons of the mouse, in place of the browser", () => {
        const done = actions();
        const detach = new Shortcuts(false, done).attach(window);
        const release = (button: number) => {
            const event = new MouseEvent("mouseup", { button, bubbles: true, cancelable: true });
            document.body.dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(release(3)).toBe(true);
        expect(done.back).toHaveBeenCalledOnce();
        expect(done.forward).not.toHaveBeenCalled();
        expect(release(4)).toBe(true);
        expect(done.forward).toHaveBeenCalledOnce();
        expect(release(0)).toBe(false);
        detach();
        release(3);
        expect(done.back).toHaveBeenCalledOnce();
    });
});
