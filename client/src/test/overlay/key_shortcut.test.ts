import { describe, expect, it } from "vitest";
import { KeyShortcut } from "../../components/overlay/KeyShortcut";

describe("KeyShortcut", () => {
    it.each([
        ["Ctrl Enter", "Control+Enter"],
        ["Ctrl N", "Control+N"],
        ["Cmd K", "Meta+K"],
        ["Del", "Delete"],
        ["F2", "F2"],
        ["Ctrl Click", undefined],
    ])("names the shortcut %s as %s", (hint, keys) => {
        expect(KeyShortcut.aria(hint)).toBe(keys);
    });
});
