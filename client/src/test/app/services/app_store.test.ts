import { describe, expect, it } from "vitest";
import { AppStore } from "../../../js/app/services/AppStore";

describe("AppStore", () => {
    it("hands every caller the same load", () => {
        expect(AppStore.load()).toBe(AppStore.load());
    });
});
