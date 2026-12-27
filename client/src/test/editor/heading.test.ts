import { describe, expect, it } from "vitest";
import { NoteHeading } from "../../js/app/editor/NoteHeading";

describe("a first heading that says the title again", () => {
    it("is found without regard to case and outer spaces", () => {
        expect(NoteHeading.repeats("#  squash  \n\nOne plant.", "Squash")).toBe(true);
        expect(NoteHeading.repeats("# Squash #\r\nOne plant.", " Squash ")).toBe(true);
        expect(NoteHeading.repeats("\uFEFF# Squash", "Squash")).toBe(true);
    });

    it("is not found for other words, other levels or a later line", () => {
        expect(NoteHeading.repeats("# Garden journal", "Welcome")).toBe(false);
        expect(NoteHeading.repeats("## Squash", "Squash")).toBe(false);
        expect(NoteHeading.repeats("\n# Squash", "Squash")).toBe(false);
        expect(NoteHeading.repeats("#Squash", "Squash")).toBe(false);
    });

    it("gives its words without the marks", () => {
        expect(NoteHeading.name("# **Rose** beds")).toBe("Rose beds");
        expect(NoteHeading.name("# [[Rose]] beds #\nPeas")).toBe("Rose beds");
        for (const line of ["## Rose", "Rose", "#  "]) expect(NoteHeading.name(line)).toBeNull();
    });
});
