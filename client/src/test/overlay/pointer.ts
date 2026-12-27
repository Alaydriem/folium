export class Pointer {
    // A click from a finger or a mouse. A click from a key has `detail` 0.
    static click(): MouseEvent {
        return new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
    }

    static event(type: string, x: number, y: number, init: PointerEventInit = {}): PointerEvent {
        return new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            pointerType: "touch",
            pointerId: 1,
            isPrimary: true,
            ...init,
        });
    }
}
