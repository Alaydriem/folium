/** How much of the window the keyboard of a touch screen covers. */
export class PhoneKeyboard {
    static inset(layout: number, visible: number, top: number): number {
        return Math.max(0, Math.round(layout - visible - top));
    }

    // Calls `changed` when the covered part changes, and `reveal` when the cursor can be out of
    // sight. A phone either lays the keyboard over the window or makes the window smaller. The
    // result stops that.
    static watch(changed: (inset: number) => void, reveal: () => void): () => void {
        const view = window.visualViewport;
        if (!view) return () => {};
        let height = window.innerHeight;
        const read = () => {
            const inset = PhoneKeyboard.inset(window.innerHeight, view.height, view.offsetTop);
            const smaller = window.innerHeight < height;
            height = window.innerHeight;
            changed(inset);
            if (inset > 0 || (smaller && PhoneKeyboard.typing())) reveal();
        };
        view.addEventListener("resize", read);
        view.addEventListener("scroll", read);
        read();
        return () => {
            view.removeEventListener("resize", read);
            view.removeEventListener("scroll", read);
        };
    }

    private static typing(): boolean {
        const field = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
        return !!document.activeElement?.closest(field);
    }
}
