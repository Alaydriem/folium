import { describe, expect, it } from "vitest";
import { HistoryText } from "../../components/sync/HistoryText";

const DAY = 86_400_000;

describe("HistoryText", () => {
    it("counts the days that a deleted file stays", () => {
        expect(HistoryText.left(0, 0)).toBe("30 days left");
        expect(HistoryText.left(0, 3 * DAY + 1)).toBe("27 days left");
        expect(HistoryText.left(0, 29 * DAY)).toBe("1 day left");
        expect(HistoryText.left(0, 31 * DAY)).toBe("0 days left");
    });
});
