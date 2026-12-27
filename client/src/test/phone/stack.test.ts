import { describe, expect, it } from "vitest";
import { PhoneStack } from "../../components/phone/PhoneStack";
import type { PhonePlace } from "../../components/phone/PhonePlace";

const note = (path: string): PhonePlace => ({
    view: "screen",
    target: { kind: "note", repoId: "r", path },
});

describe("phone back stack", () => {
    it("goes back through the places in the order they were visited", () => {
        const stack = new PhoneStack();
        stack.visit(note("a.md"));
        stack.visit({ view: "idea" });

        expect(stack.back()).toEqual(note("a.md"));
        expect(stack.back()).toEqual({ view: "files" });
        expect(stack.back()).toBeNull();
        expect(stack.top).toEqual({ view: "files" });
    });

    it("counts a place that is visited twice in a row once", () => {
        const stack = new PhoneStack();
        stack.visit(note("a.md"));
        stack.visit(note("a.md"));

        expect(stack.back()).toEqual({ view: "files" });
    });
});
