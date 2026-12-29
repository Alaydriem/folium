<script lang="ts">
    import { onMount } from "svelte";
    import { open } from "@tauri-apps/plugin-dialog";
    import type { RepoSettings } from "../../js/bindings/RepoSettings";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import DyePicker from "./DyePicker.svelte";

    interface Props {
        services: ShellServices;
        ondone: (repoId: string) => void;
        onback?: () => void;
    }
    let { services, ondone, onback }: Props = $props();

    // The pause in typing after which the folder is asked for.
    const PAUSE_MS = 200;

    // A phone has no folder to pick, and Folium keeps the notebook.
    const picker = $derived(!services.platform.mobile);

    let name = $state("");
    let look = $state<Pick<RepoSettings, "color" | "dye" | "icon">>({
        color: "Purple",
        dye: null,
        icon: null,
    });
    // Null: Documents.
    let parent = $state<string | null>(null);
    let folder = $state("");
    // Null while it is looked up whether git has a name and an email address.
    let asks = $state<boolean | null>(null);
    let author = $state("");
    let email = $state("");
    let busy = $state(false);
    let failure = $state("");
    const complete = $derived(
        !busy && !!name.trim() && asks !== null && (!asks || (!!author.trim() && !!email.trim())),
    );

    onMount(async () => {
        const setup = services.repos.author;
        asks = await setup.missing();
        if (!asks) return;
        try {
            const found = await setup.suggested();
            author ||= found.name ?? "";
            email ||= found.email ?? "";
        } catch {
            // The fields stay empty.
        }
    });

    $effect(() => {
        if (!picker) return;
        const typed = name.trim();
        const above = parent;
        if (!typed) {
            folder = "";
            return;
        }
        const timer = setTimeout(() => void show(typed, above), PAUSE_MS);
        return () => clearTimeout(timer);
    });

    // An answer for an older name or folder is dropped.
    async function show(typed: string, above: string | null): Promise<void> {
        const current = () => typed === name.trim() && above === parent;
        try {
            const place = await services.repos.notebookPlace(typed, above);
            if (current()) folder = place.shown;
        } catch (error) {
            if (current()) failure = String(error);
        }
    }

    async function choose(): Promise<void> {
        const picked = await open({ directory: true, multiple: false });
        if (picked) parent = picked;
    }

    async function create(event: SubmitEvent): Promise<void> {
        event.preventDefault();
        if (!complete) return;
        busy = true;
        failure = "";
        // The form can go away when the list has the notebook, before the add is over.
        const done = ondone;
        // The fields can still be typed in while this runs.
        const [typed, above, chosen] = [name.trim(), parent, look];
        try {
            if (asks) await services.repos.author.save(author, email);
            // Asked again, so that the folder is the one of the name as it is now.
            const root = picker ? (await services.repos.notebookPlace(typed, above)).root : null;
            const repo = await services.repos.add({
                kind: "New",
                root,
                name: typed,
                dye: chosen.dye,
                icon: chosen.icon,
            });
            done(repo.id);
        } catch (error) {
            failure = String(error);
            busy = false;
        }
    }
</script>

<form onsubmit={create}>
    <div class="title">
        {#if onback}
            <span class="phone">
                <RoundButton aria-label="Back" onclick={onback}>
                    {#snippet icon()}<Glyph name="back" />{/snippet}
                </RoundButton>
            </span>
        {/if}
        <h2>Start a notebook</h2>
    </div>
    {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
    <div class="part">
        <SectionLabel text="Name" />
        <InputField label="Name" placeholder="Name" bind:value={name} autocomplete="off">
            {#snippet icon()}<Glyph name="pencil" />{/snippet}
        </InputField>
    </div>
    <div class="part">
        <SectionLabel text="Icon" />
        <DyePicker settings={look} onchange={(next) => (look = { ...look, ...next })} />
    </div>
    {#if picker}
        <div class="part">
            <SectionLabel text="Folder on this PC" />
            <div class="folder">
                <div class="path">
                    <InputField
                        label="Folder on this PC"
                        placeholder="Folder on this PC"
                        value={folder}
                        readonly
                    >
                        {#snippet icon()}<Glyph name="folder" />{/snippet}
                    </InputField>
                </div>
                <PillButton kind="quiet" label="Choose" onclick={choose} />
            </div>
        </div>
    {/if}
    {#if asks}
        <div class="part">
            <div class="who">
                <div class="part">
                    <SectionLabel text="Your name" />
                    <InputField
                        label="Your name"
                        placeholder="Your name"
                        bind:value={author}
                        autocomplete="name"
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </div>
                <div class="part">
                    <SectionLabel text="Your email address" />
                    <InputField
                        kind="email"
                        label="Your email address"
                        placeholder="Your email address"
                        bind:value={email}
                        autocomplete="email"
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </div>
            </div>
            <p class="note">Git writes them into the history of this notebook.</p>
        </div>
    {/if}
    <div class="actions">
        <PillButton type="submit" label="Create" disabled={!complete} />
        {#if onback}
            <span class="desk">
                <PillButton kind="quiet" label="Back" onclick={onback} />
            </span>
        {/if}
    </div>
</form>

<style>
    form {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
        min-height: 100%;
        padding: var(--size-20);
    }

    .title {
        display: flex;
        align-items: center;
        gap: var(--size-8);
    }

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-24);
        font-weight: 700;
        line-height: var(--size-32);
    }

    .part {
        display: flex;
        flex-direction: column;
        gap: var(--size-8);
        min-width: 0;
    }

    .part :global(.dye-picker) {
        padding: 0;
    }

    .folder {
        display: flex;
        align-items: center;
        gap: var(--size-8);
    }

    .path {
        flex: 1;
        min-width: 0;
    }

    .who {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--size-12);
    }

    .note,
    .failure {
        margin: 0;
        overflow-wrap: anywhere;
    }

    .note {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .failure {
        color: var(--color-clay);
    }

    .actions {
        display: flex;
        gap: var(--size-10);
    }

    .phone {
        display: none;
    }

    .desk {
        display: contents;
    }

    @container folium (max-width: 559.98px) {
        form {
            padding-inline: var(--inset-phone);
        }

        h2 {
            font-size: var(--type-19);
        }

        .phone {
            display: contents;
        }

        .desk {
            display: none;
        }

        .who {
            grid-template-columns: minmax(0, 1fr);
        }

        .actions {
            flex-direction: column;
            margin-top: auto;
        }
    }
</style>
