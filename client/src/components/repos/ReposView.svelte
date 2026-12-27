<script lang="ts">
    import { open } from "@tauri-apps/plugin-dialog";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { untrack } from "svelte";
    import { ShellContext } from "../shell/ShellContext";
    import AuthorStep from "./AuthorStep.svelte";
    import CloneForm from "./CloneForm.svelte";
    import CloneRow from "./CloneRow.svelte";
    import CloneStatus from "./CloneStatus.svelte";
    import OpenForm from "./OpenForm.svelte";
    import FirstStart from "./FirstStart.svelte";
    import RepoRow from "./RepoRow.svelte";
    import RepoSettingsForm from "./RepoSettingsForm.svelte";

    const services = ShellContext.use();
    const { repos, current, sync, ready } = services.repos;
    const overlays = services.overlays;
    const clones = services.repos.clones.jobs;

    // The repo whose settings show: the one that was chosen here, or the one of the sidebar.
    let chosen = $state<string | null>(null);
    const selected = $derived(
        $repos.find((repo) => repo.id === chosen) ??
            $repos.find((repo) => repo.id === $current) ??
            $repos[0],
    );
    const first = $derived($ready && $repos.length === 0 && $clones.length === 0);
    // The first start asks for the name of git before the first repo. Null while that is looked up.
    let naming = $state<boolean | null>(null);
    $effect(() => {
        if (!first) return;
        untrack(() => {
            void services.repos.author.needed(true).then((needed) => (naming = needed));
        });
    });
    // A phone has no folder to pick, so its main action is to clone.
    const picker = !services.platform.mobile;

    let failure = $state("");
    let address = $state("");
    let job = $state("");
    // The clone whose steps stand in the place of the settings, on a wide window.
    let watched = $state("");
    const running = $derived($clones.find((entry) => entry.id === watched && !entry.failure));
    let picked = $state("");

    async function folder(): Promise<string | null> {
        return await open({ directory: true, multiple: false });
    }

    async function add(kind: "Open" | "New"): Promise<void> {
        failure = "";
        try {
            const root = picker ? await folder() : null;
            if (kind === "Open") {
                if (!root) return;
                // A folder that can sync is added only after the person saw that it will.
                if (await services.repos.folderSyncs(root)) {
                    picked = root;
                    overlays.panel.open({ label: "Open a folder", content: openForm });
                } else {
                    chosen = (await services.repos.add({ kind, root, sync: false })).id;
                }
            } else if (root || !picker) {
                chosen = (await services.repos.add({ kind, root })).id;
            }
        } catch (error) {
            failure = String(error);
        }
    }

    // A phone has no room beside the list, and a failed clone needs its form.
    function look(entry: { id: string; failure: string }): void {
        if (overlays.store.narrow || entry.failure) clone("", entry.id);
        else watched = entry.id;
    }

    // The form comes back with what was typed, so it is shown before the clone is stopped.
    function cancel(id: string): void {
        clone("", id);
        void services.repos.clones.cancel(id);
    }

    function clone(typed = "", shown = ""): void {
        address = typed;
        job = shown;
        overlays.panel.open({
            label: "Clone from a link",
            content: cloneForm,
            width: "var(--width-clone)",
            page: true,
        });
    }
</script>

{#snippet openForm()}
    <OpenForm {services} root={picked} onadded={(id) => (chosen = id)} />
{/snippet}

{#snippet cloneForm()}
    <CloneForm {services} {address} {job} onadded={(id) => (chosen = id)} />
{/snippet}

{#if first && naming}
    <div class="step">
        <AuthorStep setup={services.repos.author} ondone={() => (naming = false)} />
    </div>
{:else if first && naming === false}
    <FirstStart
        {picker}
        {failure}
        onopen={() => add("Open")}
        onnew={() => add("New")}
        onclone={(typed) => clone(typed)}
    />
{:else if !first}
    <div class="repos">
        <div class="page">
            <div class="list">
                <h1>Repos</h1>
                {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
                <ul>
                    {#each $repos as repo (repo.id)}
                        <RepoRow
                            {services}
                            {repo}
                            state={$sync[repo.id] ?? { kind: "Off" }}
                            selected={!running && repo.id === selected?.id}
                            onchoose={() => {
                                chosen = repo.id;
                                watched = "";
                            }}
                        />
                    {/each}
                    {#each $clones as entry (entry.id)}
                        <CloneRow
                            job={entry}
                            selected={entry.id === running?.id}
                            onchoose={() => look(entry)}
                        />
                    {/each}
                </ul>
                <div class="add">
                    {#if picker}
                        <PillButton kind="quiet" label="Open a folder" onclick={() => add("Open")}>
                            {#snippet children()}
                                <Glyph name="folder" />Open a folder
                            {/snippet}
                        </PillButton>
                    {/if}
                    <PillButton kind="quiet" label="Clone from a link" onclick={() => clone()}>
                        {#snippet children()}<Glyph name="link" />Clone from a link{/snippet}
                    </PillButton>
                    <PillButton kind="quiet" onclick={() => add("New")}>
                        {#snippet children()}<Glyph name="plus" />New repo{/snippet}
                    </PillButton>
                </div>
            </div>
            {#if running}
                <div class="settings watched">
                    <CloneStatus job={running} />
                    <div>
                        <PillButton
                            kind="quiet"
                            label="Cancel"
                            disabled={running.canceling}
                            onclick={() => cancel(running.id)}
                        />
                    </div>
                </div>
            {:else if selected}
                <div class="settings">
                    {#key selected.id}
                        <RepoSettingsForm {services} repo={selected} />
                    {/key}
                </div>
            {/if}
        </div>
    </div>
{/if}

<style>
    .step {
        height: 100%;
        max-width: var(--width-page);
        margin: 0 auto;
        overflow: auto;
        padding-top: var(--size-34);
    }

    .repos {
        height: 100%;
        overflow: auto;
        padding: var(--size-34) var(--size-30);
    }

    .page {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--size-40);
        width: 100%;
        max-width: calc(var(--width-page) + var(--size-300));
        margin: 0 auto;
    }

    .list {
        display: flex;
        flex: 1 1 var(--size-300);
        flex-direction: column;
        gap: var(--size-18);
        min-width: 0;
    }

    .settings {
        flex: 2.4 1 calc(var(--size-300) + var(--size-130));
        min-width: 0;
    }

    .watched {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
    }

    h1 {
        margin: 0;
        padding-left: var(--size-16);
        color: var(--color-ink);
        font-size: var(--type-32);
        font-weight: 700;
        line-height: var(--size-38);
    }

    ul {
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .add {
        display: flex;
        flex-wrap: wrap;
        gap: var(--size-8);
        padding: 0 var(--size-12);
    }

    /* The top bar of a phone names the page. */
    @container folium (max-width: 559.98px) {
        .repos {
            padding: var(--size-16) var(--size-20);
        }

        h1 {
            display: none;
        }
    }

    .failure {
        margin: 0;
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }
</style>
