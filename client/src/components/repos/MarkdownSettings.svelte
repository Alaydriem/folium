<script lang="ts">
    import { open } from "@tauri-apps/plugin-dialog";
    import { onMount } from "svelte";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { ShellContext } from "../shell/ShellContext";

    const { api, platform } = ShellContext.use();

    let folders = $state<string[]>([]);
    let failure = $state("");

    // One folder can be written in more than one way, and it counts once.
    function same(one: string, other: string): boolean {
        const key = (path: string) => {
            if (!platform.windows) return path.replace(/\/+$/, "");
            return path.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
        };
        return key(one) === key(other);
    }

    async function run(step: () => Promise<void>): Promise<void> {
        failure = "";
        try {
            await step();
        } catch (error) {
            failure = String(error);
        }
    }

    // The last change of the folders. The next one starts when it is done, so it reads its result.
    let changed: Promise<unknown> = Promise.resolve();

    // The settings are read just before they are written, so no other setting goes back.
    function keep(change: (kept: string[]) => string[]): Promise<void> {
        const done = changed.then(async () => {
            const app = await api.getAppSettings();
            const next = change(app.trusted_folders);
            if (next === app.trusted_folders) return;
            folders = (await api.setAppSettings({ ...app, trusted_folders: next })).trusted_folders;
        });
        changed = done.catch(() => {});
        return done;
    }

    function add(): void {
        void run(async () => {
            const chosen = await open({ directory: true, multiple: false });
            if (typeof chosen !== "string") return;
            await keep((kept) =>
                kept.some((folder) => same(folder, chosen)) ? kept : [...kept, chosen],
            );
        });
    }

    function remove(gone: string): void {
        void run(() => keep((kept) => kept.filter((folder) => folder !== gone)));
    }

    onMount(() => {
        void run(async () => {
            folders = (await api.getAppSettings()).trusted_folders;
        });
    });
</script>

<RowGroup>
    <SettingLine
        title="Markdown files"
        text={platform.windows
            ? "Open .md files with Folium, also outside a notebook"
            : "Choose Folium for .md files in the file manager."}
    >
        {#snippet end()}
            {#if platform.windows}
                <PillButton
                    kind="quiet"
                    label="Choose in Windows..."
                    onclick={() => void run(() => api.chooseMarkdownApp())}
                />
            {/if}
        {/snippet}
    </SettingLine>
    <SettingLine
        title="Trusted folders"
        text="Pages in files below these folders load by themselves"
    >
        {#snippet end()}
            <PillButton kind="quiet" label="Add folder..." onclick={add} />
        {/snippet}
    </SettingLine>
    {#if folders.length}
        <ul>
            {#each folders as folder (folder)}
                <li>
                    <span title={folder}>{folder}</span>
                    <PillButton
                        kind="quiet"
                        label="Remove"
                        aria-label="Remove {folder}"
                        onclick={() => remove(folder)}
                    />
                </li>
            {/each}
        </ul>
    {/if}
    {#if failure}<p role="alert">{failure}</p>{/if}
</RowGroup>

<style>
    ul {
        margin: 0;
        padding: 0 0 var(--size-8);
        list-style: none;
    }

    li {
        display: flex;
        align-items: center;
        gap: var(--size-12);
        padding: var(--size-4) var(--size-20);
    }

    li span {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        color: var(--color-soft);
        font-family: var(--font-mono);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    p {
        margin: 0;
        padding: var(--size-14) var(--size-20);
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }

    /* With little room the whole path is shown, on as many lines as it takes. */
    @container folium (max-width: 559.98px) {
        li span {
            white-space: normal;
            overflow-wrap: anywhere;
        }
    }
</style>
