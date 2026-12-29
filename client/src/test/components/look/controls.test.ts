import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Chip from "../../../components/look/parts/Chip.svelte";
import InputField from "../../../components/look/parts/InputField.svelte";
import PillButton from "../../../components/look/parts/PillButton.svelte";
import RoundButton from "../../../components/look/parts/RoundButton.svelte";
import Switch from "../../../components/look/parts/Switch.svelte";

describe("PillButton", () => {
    it("is a button with its label as the name, and the keyboard presses it", async () => {
        const onclick = vi.fn();
        render(PillButton, { label: "Open note", onclick });

        await userEvent.tab();
        await userEvent.keyboard("{Enter}");

        expect(screen.getByRole("button", { name: "Open note" })).toHaveFocus();
        expect(onclick).toHaveBeenCalledOnce();
    });

    it("does nothing when it is disabled", async () => {
        const onclick = vi.fn();
        render(PillButton, { label: "Delete", disabled: true, onclick });

        await userEvent.click(screen.getByRole("button", { name: "Delete" }));

        expect(onclick).not.toHaveBeenCalled();
    });
});

describe("RoundButton", () => {
    it("takes its name from the label, because it has no text", () => {
        render(RoundButton, { "aria-label": "Search" });

        expect(screen.getByRole("button", { name: "Search" })).toBeEnabled();
    });
});

describe("Chip", () => {
    it("says whether it is chosen", () => {
        render(Chip, { label: "All", selected: true });

        expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    });
});

describe("Switch", () => {
    it("is a switch that says whether it is on, and Space changes it", async () => {
        const onchange = vi.fn();
        render(Switch, { on: false, label: "Sync", onchange });
        const toggle = screen.getByRole("switch", { name: "Sync" });
        expect(toggle).toHaveAttribute("aria-checked", "false");

        toggle.focus();
        await userEvent.keyboard(" ");

        expect(onchange).toHaveBeenCalledWith(true);
    });
});

describe("InputField", () => {
    it("is named by its hint and takes typed text", async () => {
        const oninput = vi.fn();
        render(InputField, { placeholder: "Search notes and artifacts", oninput });
        const input = screen.getByRole("textbox", { name: "Search notes and artifacts" });

        await userEvent.type(input, "rain");

        expect(input).toHaveValue("rain");
        expect(oninput).toHaveBeenCalled();
    });

    const input = (props: Record<string, unknown>) => {
        render(InputField, { placeholder: "Field", ...props });
        return screen.getByPlaceholderText("Field");
    };
    const PLAIN = { autocapitalize: "none", autocorrect: "off", spellcheck: "false" };

    it.each([
        ["email", { type: "email", inputmode: "email", ...PLAIN }],
        // Not the type "url": its form check refuses an address such as git@host:repo.git.
        ["address", { type: "text", inputmode: "url", ...PLAIN }],
        ["code", { type: "text", ...PLAIN }],
    ])("types a field of the kind %s as it is", (kind, expected) => {
        const field = input({ kind });

        for (const [name, value] of Object.entries(expected)) {
            expect(field).toHaveAttribute(name, value);
        }
    });

    it("changes nothing for plain text", () => {
        const field = input({});

        expect(field).toHaveAttribute("type", "text");
        for (const name of ["inputmode", ...Object.keys(PLAIN)]) {
            expect(field).not.toHaveAttribute(name);
        }
    });

    it("keeps a type that is given", () => {
        expect(input({ kind: "code", type: "password" })).toHaveAttribute("type", "password");
    });
});
