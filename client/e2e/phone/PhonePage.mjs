// The page of the app over the debugging port of its webview. An Android webview has no browser
// contexts, which Playwright needs, so this speaks the protocol itself.
export class PhonePage {
    static WAIT = 30_000;

    constructor(socket) {
        this.socket = socket;
        this.open = true;
        this.last = 0;
        this.waiting = new Map();
        socket.addEventListener("message", ({ data }) => this.take(JSON.parse(data)));
        socket.addEventListener("close", () => {
            this.open = false;
            for (const { failed } of this.waiting.values()) failed(new Error("the page went away"));
            this.waiting.clear();
        });
    }

    static async attach(port) {
        const end = Date.now() + PhonePage.WAIT;
        for (;;) {
            const page = await PhonePage.connect(port).catch(() => null);
            if (page && (await page.ready().catch(() => false))) return page;
            page?.close();
            if (Date.now() > end) throw new Error("the page of the app did not answer");
            await new Promise((done) => setTimeout(done, 300));
        }
    }

    static async connect(port) {
        const answer = await fetch(`http://127.0.0.1:${port}/json`);
        const target = (await answer.json()).find(({ type }) => type === "page");
        const socket = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${target.id}`);
        await new Promise((done, failed) => {
            socket.addEventListener("open", done, { once: true });
            socket.addEventListener("error", failed, { once: true });
        });
        return new PhonePage(socket);
    }

    ready() {
        return this.evaluate(
            () => !!window.__TAURI_INTERNALS__?.invoke && !!document.querySelector("main.main"),
        );
    }

    close() {
        this.open = false;
        this.socket.close();
    }

    take(message) {
        const asked = this.waiting.get(message.id);
        if (!asked) return;
        this.waiting.delete(message.id);
        if (message.error) asked.failed(new Error(message.error.message));
        else asked.done(message.result);
    }

    send(method, params = {}) {
        const id = ++this.last;
        return new Promise((done, failed) => {
            const timer = setTimeout(() => {
                this.waiting.delete(id);
                failed(new Error(`no answer to ${method}`));
            }, PhonePage.WAIT * 4);
            const settle = (then) => (value) => {
                clearTimeout(timer);
                then(value);
            };
            this.waiting.set(id, { done: settle(done), failed: settle(failed) });
            this.socket.send(JSON.stringify({ id, method, params }));
        });
    }

    // Runs `code` in the page with these arguments, and gives its result.
    async evaluate(code, ...args) {
        const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
            expression: `(${code})(...${JSON.stringify(args)})`,
            awaitPromise: true,
            returnByValue: true,
        });
        if (exceptionDetails) {
            const { exception, text } = exceptionDetails;
            throw new Error(String(exception?.description ?? exception?.value ?? text));
        }
        return result.value;
    }

    invoke(command, args = {}) {
        return this.evaluate(
            (name, given) => window.__TAURI_INTERNALS__.invoke(name, given),
            command,
            args,
        );
    }

    // The words that a person can see now.
    text() {
        return this.evaluate(() => document.body.innerText);
    }

    async until(what, check, timeout = PhonePage.WAIT) {
        const end = Date.now() + timeout;
        for (;;) {
            const found = await check();
            if (found) return found;
            if (Date.now() > end) throw new Error(`not seen: ${what}`);
            await new Promise((done) => setTimeout(done, 200));
        }
    }

    // Presses the button that shows these words or has them as its label.
    async press(words) {
        await this.until(`the button ${words}`, () =>
            this.evaluate((wanted) => {
                const buttons = [...document.querySelectorAll("button, [role=treeitem]")];
                const found = buttons.find((button) => {
                    const label = button.getAttribute("aria-label") ?? "";
                    const shown = button.checkVisibility() && !button.closest("[inert]");
                    return shown && (button.innerText.includes(wanted) || label.includes(wanted));
                });
                found?.click();
                return !!found;
            }, words),
        );
    }

    // Writes at the end of the note that shows, as a keyboard does.
    async type(text) {
        await this.until("the editor", () => this.focusEditor());
        // The editor needs a moment after the focus, as it has with a person.
        await new Promise((done) => setTimeout(done, 500));
        const control = 2;
        await this.key({ key: "End", windowsVirtualKeyCode: 35, modifiers: control });
        for (const [at, line] of text.split("\n").entries()) {
            if (at > 0) await this.key({ key: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
            if (line) await this.send("Input.insertText", { text: line });
        }
    }

    editing() {
        return this.evaluate(() =>
            [...document.querySelectorAll(".cm-content")].some((one) => one.checkVisibility()),
        );
    }

    focusEditor() {
        return this.evaluate(() => {
            const shown = [...document.querySelectorAll(".cm-content")];
            const editor = shown.find((one) => one.checkVisibility());
            editor?.focus();
            return !!editor && document.activeElement === editor;
        });
    }

    async key(given) {
        const key = { code: given.key, ...given };
        await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
        await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...key, text: undefined });
    }
}
