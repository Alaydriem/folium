import { describe, expect, it } from "vitest";
import { EntryLook } from "../../../components/look/parts/EntryLook";

describe("EntryLook", () => {
    it.each([
        ["Plan.md", "Plan"],
        ["Chart.html", "Chart"],
        ["Seed order.pdf", "Seed order.pdf"],
        [".md", ".md"],
    ])("shows %s as %s", (name, label) => {
        expect(EntryLook.label(name)).toBe(label);
    });
});
