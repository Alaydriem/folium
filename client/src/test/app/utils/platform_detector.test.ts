import { describe, expect, it, vi } from "vitest";
import { platform } from "@tauri-apps/plugin-os";
import PlatformDetector from "../../../js/app/utils/PlatformDetector";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: vi.fn() }));

describe("PlatformDetector", () => {
    it.each([
        ["macos", true],
        ["ios", false],
        ["windows", false],
        ["linux", false],
    ] as const)("on %s isMac is %s", (name, expected) => {
        vi.mocked(platform).mockReturnValue(name);
        expect(new PlatformDetector().isMac()).toBe(expected);
    });

    it("is not a Mac when the platform cannot be read", () => {
        vi.mocked(platform).mockImplementation(() => {
            throw new Error("no webview");
        });
        expect(new PlatformDetector().isMac()).toBe(false);
    });

    it.each([
        ["windows", true],
        ["macos", false],
        ["linux", false],
        ["android", false],
    ] as const)("on %s the traits of Windows are there: %s", (name, expected) => {
        vi.mocked(platform).mockReturnValue(name);
        expect(new PlatformDetector().hasWindowsTraits()).toBe(expected);
    });
});
