import { describe, expect, it } from "vitest";
import { SyncText } from "../../components/sync/SyncText";
import type { DeletionQuestion } from "../../js/bindings";

const question: DeletionQuestion = {
    incoming: false,
    count: 6799,
    still_on_disk: 5999,
    folders: [
        { folder: "Garden/Beds", count: 2 },
        { folder: "", count: 1 },
        { folder: "Garden/Notes", count: 6729 },
    ],
    rule: { file: "C:/Users/someone/.gitignore", line: 7, pattern: "docs/" },
};

describe("the deletion question", () => {
    it("says how many files go and how many are still on the computer", () => {
        expect(SyncText.deletionTitle(question)).toBe("This sync would remove 6,799 files");
        expect(SyncText.deletionBody(question)).toBe(
            "Nothing has been sent. 5,999 of these files are still on this device in other " +
                "folders, but an ignore rule hides at least one of those folders from git.",
        );
    });

    it("says that the removal comes from elsewhere when it does", () => {
        const incoming = { ...question, incoming: true, count: 1, still_on_disk: 0, rule: null };
        expect(SyncText.deletionTitle(incoming)).toBe(
            "Changes from another device would remove 1 file",
        );
        expect(SyncText.deletionBody(incoming)).toBe("Nothing has changed on this device.");
    });

    it("says what is being done after an answer", () => {
        const incoming = { ...question, incoming: true, count: 61 };
        const outgoing = { ...question, count: 61 };
        expect(SyncText.deletionWork(incoming, "Remove")).toBe("Removing 61 files…");
        expect(SyncText.deletionWork(outgoing, "Remove")).toBe(
            "Removing 61 files from the notebook…",
        );
        expect(SyncText.deletionWork(incoming, "Keep")).toBe("Keeping 61 files…");
        expect(SyncText.deletionWork(outgoing, "Keep")).toBe("Keeping 61 files…");
        expect(SyncText.deletionWork({ ...question, count: 1 }, "Keep")).toBe("Keeping 1 file…");
        expect(SyncText.deletionWork(question, "Later")).toBe("");
    });

    it("lists the folder with the most files first, and names the top of the repo", () => {
        expect(SyncText.folders(question).map((row) => [row.name, row.count])).toEqual([
            ["Garden / Notes", "6,729"],
            ["Garden / Beds", "2"],
            ["Top of the notebook", "1"],
        ]);
    });

    it("names the global ignore file by what it is, and one of the repo by its path", () => {
        expect(SyncText.ruleLead(question.rule!)).toBe(
            "The rule is on line 7 of your global .gitignore:",
        );
        expect(SyncText.ruleLead({ file: "a/.gitignore", line: 2, pattern: "b/" })).toBe(
            "The rule is on line 2 of a/.gitignore:",
        );
    });
});

describe("the words for a state", () => {
    it("has a title for each state that asks nothing", () => {
        const title = (state: Parameters<typeof SyncText.headline>[0]) =>
            SyncText.headline(state, 0).title;
        expect(title({ kind: "Off" })).toBe("Sync is off");
        expect(title({ kind: "Idle", at_ms: null, local: false })).toBe("Not synced yet");
        expect(title({ kind: "Running" })).toBe("Syncing");
        expect(title({ kind: "Offline", at_ms: null, unsent: 3 })).toBe("Offline");
        expect(title({ kind: "Paused", reason: "r" })).toBe("Sync is paused");
        expect(title({ kind: "Failed", message: "m", needs_token: false })).toBe("Sync failed");
    });

    it("says that a notebook with no address is only on this device", () => {
        expect(SyncText.headline({ kind: "Idle", at_ms: 1, local: true }, 2)).toEqual({
            title: "Only on this device",
            message: "Folium keeps a version of each changed file here.",
        });
    });

    it("shows the reason that Rust gives for a pause", () => {
        expect(SyncText.headline({ kind: "Paused", reason: "A merge is open." }, 0).message).toBe(
            "A merge is open.",
        );
    });
});
