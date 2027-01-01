import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import ArtifactFrame from "../../components/artifact/ArtifactFrame.svelte";
import { invokeCalls, mockInvoke } from "../tauri";

const PAST = { id: "7c41d0e", path: "art/page.html" };
const PROPS = { repoId: "sample", path: "art/page.html", mode: "tab", past: PAST } as const;

function answer() {
    return { url: "about:blank", external: false, restart: false, ask: false };
}

function refuse(): never {
    throw new Error("no");
}

const storage = () => invokeCalls().filter((call) => call.cmd.startsWith("artifact_"));

describe("a past page", () => {
    it("asks for that version, and gives the frame scripts and nothing else", async () => {
        mockInvoke({ past_page: answer });
        render(ArtifactFrame, { props: PROPS });

        const frame = await screen.findByTitle("page.html");

        expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
        expect(frame.getAttribute("allow")).toBeNull();
        expect(invokeCalls()).toEqual([
            { cmd: "past_page", args: { repo_id: "sample", place: PAST } },
        ]);
    });

    it("gets no stored data, and nothing it writes is saved", async () => {
        mockInvoke({
            past_page: answer,
            artifact_storage_all: () => ({ count: "4" }),
            artifact_storage_set: () => null,
        });
        render(ArtifactFrame, { props: PROPS });

        const frame = (await screen.findByTitle("page.html")) as HTMLIFrameElement;
        const data = { folium: "storage", token: "t", page: "blank", op: "set" };
        const event = new MessageEvent("message", { data: { ...data, name: "a", value: "1" } });
        Object.defineProperty(event, "source", { value: frame.contentWindow });
        globalThis.dispatchEvent(event);
        await new Promise((done) => setTimeout(done, 0));

        expect(frame.getAttribute("name")).toBeNull();
        expect(storage()).toEqual([]);
    });

    it("asks for that version again after a failure", async () => {
        mockInvoke({ past_page: refuse });
        render(ArtifactFrame, { props: PROPS });
        await screen.findByRole("alert");

        mockInvoke({ past_page: answer });
        await userEvent.click(screen.getByRole("button", { name: "Try again" }));

        expect(await screen.findByTitle("page.html")).toBeInTheDocument();
        expect(invokeCalls().map((call) => call.cmd)).toEqual(["past_page"]);
    });
});
