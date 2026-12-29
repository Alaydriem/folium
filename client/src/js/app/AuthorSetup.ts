import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { writable, type Readable, type Writable } from "svelte/store";
import type { GitIdentity } from "../bindings";
import type { Api } from "./services/Api";
import { AppStore } from "./services/AppStore";

/**
 * The step that asks for the name and the email address of git. A person sees it one time. The
 * values go into the app settings only, and into no log.
 */
export class AuthorSetup {
    private static readonly KEY = "author_step";

    private readonly wantedStore: Writable<boolean> = writable(false);
    // True while the step is to show over the window.
    public readonly wanted: Readable<boolean> = { subscribe: this.wantedStore.subscribe };

    private waiting: (() => void)[] = [];

    constructor(private readonly api: Api) {}

    /** Whether the step is still to be shown: it was not left once, and something is missing. */
    async needed(): Promise<boolean> {
        try {
            if (await (await AppStore.load()).get<boolean>(AuthorSetup.KEY)) return false;
        } catch {
            await warn("could not look for the name of git");
            return false;
        }
        return this.missing();
    }

    /** Whether neither the app settings nor git has a name and an email address. */
    async missing(): Promise<boolean> {
        try {
            const app = await this.api.getAppSettings();
            if (app.author_name && app.author_email) return false;
            const git = await this.api.gitIdentity();
            return !(git.name && git.email);
        } catch {
            await warn("could not look for the name of git");
            return false;
        }
    }

    /** What the fields of the step start with. */
    async suggested(): Promise<GitIdentity> {
        const [app, git] = await Promise.all([this.api.getAppSettings(), this.api.gitIdentity()]);
        return { name: app.author_name ?? git.name, email: app.author_email ?? git.email };
    }

    /** Shows the step over the window when it is needed, and ends when the person left it. */
    async ask(): Promise<void> {
        if (await this.needed()) await this.show();
    }

    /**
     * For what cannot go on without the values: shows the step also when it was left once. False
     * when something is still missing after it.
     */
    async require(): Promise<boolean> {
        if (!(await this.missing())) return true;
        await this.show();
        return !(await this.missing());
    }

    private show(): Promise<void> {
        return new Promise<void>((done) => {
            this.waiting.push(done);
            this.wantedStore.set(true);
        });
    }

    async save(name: string, email: string): Promise<void> {
        const settings = await this.api.getAppSettings();
        await this.api.setAppSettings({
            ...settings,
            author_name: name.trim() || null,
            author_email: email.trim() || null,
        });
    }

    /** The person left the step, with or without values. */
    async done(): Promise<void> {
        const store = await AppStore.load();
        await store.set(AuthorSetup.KEY, true);
        await store.save();
        this.wantedStore.set(false);
        this.waiting.splice(0).forEach((done) => done());
    }
}
