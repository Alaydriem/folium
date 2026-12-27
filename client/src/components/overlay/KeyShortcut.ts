/** Turns a shortcut as a menu shows it into the form of `aria-keyshortcuts`. */
export class KeyShortcut {
    private static readonly MODIFIERS: Record<string, string> = {
        Ctrl: "Control",
        Cmd: "Meta",
        Shift: "Shift",
        Alt: "Alt",
    };

    private static readonly KEYS: Record<string, string> = {
        Del: "Delete",
        Esc: "Escape",
        Enter: "Enter",
        Tab: "Tab",
        Space: "Space",
    };

    // Undefined for a hint that is not made of keys, such as a click.
    static aria(hint: string): string | undefined {
        const parts = hint.split(" ");
        const last = parts.pop() ?? "";
        const key = KeyShortcut.KEYS[last] ?? (/^(.|F\d{1,2})$/.test(last) ? last : undefined);
        const modifiers = parts.map((part) => KeyShortcut.MODIFIERS[part]);
        if (!key || modifiers.includes(undefined as never)) return undefined;
        return [...modifiers, key].join("+");
    }
}
