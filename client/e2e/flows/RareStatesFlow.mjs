// The states that the daily work does not reach. The sync questions have their pictures in the
// flows of sync and of deletion.
import fs from "node:fs";

export class RareStatesFlow {
    name = "rare states";
    // It is heavy, so it runs only when it is named.
    asked = true;

    // A page of the test repo always opens, so the answer of the app is replaced for the picture.
    // A route of the browser does not see the requests to the app, so the page gets its own fetch.
    async answer(s, result, body) {
        await s.page.evaluate(
            ([name, value]) => {
                window.realFetch ??= window.fetch;
                window.fetch = (address, options) =>
                    String(address).endsWith("/artifact_access")
                        ? Promise.resolve(
                              new Response(JSON.stringify(value), {
                                  headers: {
                                      "Content-Type": "application/json",
                                      "Tauri-Response": name,
                                  },
                              }),
                          )
                        : window.realFetch(address, options);
            },
            [result, body],
        );
    }

    async closedPage(s, relative, shot, text) {
        await (await s.row(relative)).click();
        await s.page.locator(".screen:not([hidden])").getByText(text).waitFor();
        await s.shot(shot);
        await s.page.evaluate(() => {
            window.fetch = window.realFetch;
        });
        await s.reset();
    }

    async run(s) {
        const relative = "Notes/Gone soon.md";
        s.write("garden", relative, "This file goes while its tab is open.\n");
        await s.page.waitForTimeout(1000);
        await s.openNote("garden", relative);
        fs.rmSync(s.file("garden", relative));
        await s.page.getByText("Gone soon is gone").waitFor();
        await s.shot("rare-file-gone");
        await s.reset();

        await this.answer(s, "error", "made for the picture");
        await this.closedPage(
            s,
            "Artifacts/Home/Clock.html",
            "rare-artifact-failed",
            "This page did not open.",
        );
        // The page error of the refused request is the one this flow made.
        s.app.errors.length = 0;

        // The settings page behind the form shows the name, the email address and the device.
        await s.app.invoke("set_app_settings", {
            settings: {
                ...(await s.app.invoke("get_app_settings")),
                author_name: "E2E",
                author_email: "e2e@example.invalid",
                device_name: "E2E PC",
            },
        });
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        await s.page.getByRole("button", { name: "Clone a notebook" }).first().click();
        await s.page
            .getByRole("dialog")
            .getByRole("textbox", { name: "Address", exact: true })
            .waitFor();
        await s.shot("rare-clone-form");
        await s.page.keyboard.press("Escape");
    }
}
