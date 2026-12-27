import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it } from "vitest";
import { mockInvoke } from "../tauri";
import Page from "../../routes/+page.svelte";

describe("start page", () => {
    beforeEach(() => mockInvoke({ list_repos: () => [] }));

    it("shows the window with the repos screen when there is no repo", async () => {
        render(Page);
        expect(
            await screen.findByRole("heading", { name: "Where are your notes?" }),
        ).toBeInTheDocument();
    });
});
