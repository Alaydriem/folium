<script lang="ts">
    import { open } from "@tauri-apps/plugin-dialog";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { tick, untrack } from "svelte";
    import { ShellContext } from "../shell/ShellContext";
    import { FileActions } from "../../js/app/FileActions";
    import type { FolderCheck } from "../../js/bindings";
    import { PhoneContext } from "../phone/PhoneContext";
    import CloneForm from "./CloneForm.svelte";
    import CloneRow from "./CloneRow.svelte";
    import CloneStatus from "./CloneStatus.svelte";
    import NotebookForm from "./NotebookForm.svelte";
    import DeviceSettings from "./DeviceSettings.svelte";
    import OpenForm from "./OpenForm.svelte";
    import FirstStart from "./FirstStart.svelte";
    import RepoRow from "./RepoRow.svelte";
    import RepoSettingsForm from "./RepoSettingsForm.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import WaitingRepos from "./WaitingRepos.svelte";
    import WaitingRow from "./WaitingRow.svelte";

    interface Props {
        // False while another tab stands in front.
        active?: boolean;
    }
    let { active = true }: Props = $props();

    const services = ShellContext.use();
    const { repos, sync, ready } = services.repos;
    const overlays = services.overlays;
    const phone = PhoneContext.find();
    const clones = services.repos.clones.jobs;

    // The page that shows: one notebook, or this device when none is named or it is gone.
    const asked = services.settingsPage;
    const notebook = $derived($repos.find((repo) => repo.id === $asked.repoId));
    const waiting = services.repos.waiting.list;
    // A download of a repo from a backup has its own row.
    const others = $derived($clones.filter((entry) => !entry.waiting));
    const first = $derived($ready && $repos.length === 0 && others.length === 0);
    const restoring = services.repos.waiting.screen;
    // A download that is done shows in the list of repos, and no longer as one that waits.
    const unfetched = $derived(
        $waiting.filter((entry) => !$repos.some((repo) => repo.id === entry.id)),
    );
    // The form of a new notebook stands in the place of the first start.
    let starting = $state(false);
    // The back gesture of a phone leaves it.
    $effect(() => {
        if (!starting || !first) return;
        return untrack(() => phone?.over(() => (starting = false)));
    });
    // A phone has no folder to pick, so its main action is to clone.
    const picker = !services.platform.mobile;

    let failure = $state("");
    let job = $state("");
    // The clone whose steps stand in the place of the settings, on a wide window.
    let watched = $state("");
    const running = $derived($clones.find((entry) => entry.id === watched && !entry.failure));
    const device = $derived(!running && !notebook);
    let picked = $state.raw<{ root: string; check: FolderCheck }>();

    // A page stays in place once it was seen, so that what was typed there is still there.
    let visited = $state<string[]>([]);
    let visitedDevice = $state(false);
    $effect(() => {
        const id = notebook?.id;
        const here = device;
        untrack(() => {
            if (id && !visited.includes(id)) visited.push(id);
            if (here) visitedDevice = true;
        });
    });

    let view = $state<HTMLDivElement>();
    $effect(() => {
        const { part } = $asked;
        untrack(() => {
            watched = "";
            void show(part);
        });
    });

    async function show(part?: string): Promise<void> {
        await tick();
        if (!view) return;
        view.scrollTop = 0;
        if (!part) return;
        const found = view.querySelector(`.sheet:not([hidden]) [data-part="${part}"]`);
        found?.scrollIntoView?.({ block: "start" });
    }

    function choose(repoId: string | null): void {
        watched = "";
        services.settingsPage.set({ repoId });
    }

    async function folder(): Promise<string | null> {
        return await open({ directory: true, multiple: false });
    }

    async function openFolder(): Promise<void> {
        failure = "";
        try {
            const root = await folder();
            if (!root) return;
            const check = await services.repos.lookAtFolder(root);
            // A folder that can sync or that has no git is added only after the person saw it.
            if (check.git && !check.remote) {
                const added = await services.repos.add({
                    kind: "Open",
                    root,
                    sync: false,
                    make: false,
                });
                choose(added.id);
            } else {
                picked = { root, check };
                overlays.panel.open({ label: "Open a folder", content: openForm });
            }
        } catch (error) {
            failure = String(error);
        }
    }

    function startPanel(): void {
        overlays.panel.open({
            label: "Start a notebook",
            content: startForm,
            width: "var(--width-clone)",
            page: true,
        });
    }

    // A new notebook is ready to write in: a note on a wide window, the files on a phone.
    function started(repoId: string): void {
        // So that the cards show again once no notebook is left.
        starting = false;
        overlays.panel.close();
        if (overlays.store.narrow) phone?.files();
        else void new FileActions(services).newUntitled(repoId);
    }

    // A phone has no room beside the list, and a failed clone needs its form.
    function look(entry: { id: string; failure: string }): void {
        if (overlays.store.narrow || entry.failure) clone(entry.id);
        else watched = entry.id;
    }

    // The form comes back with what was typed, so it is shown before the clone is stopped.
    function cancel(id: string): void {
        clone(id);
        void services.repos.clones.cancel(id);
    }

    function clone(shown = ""): void {
        job = shown;
        overlays.panel.open({
            label: "Clone a notebook",
            content: cloneForm,
            width: "var(--width-clone)",
            page: true,
        });
    }
</script>

{#snippet openForm()}
    {#if picked}
        <OpenForm {services} root={picked.root} check={picked.check} onadded={choose} />
    {/if}
{/snippet}

{#snippet cloneForm()}
    <CloneForm {services} {job} onadded={choose} />
{/snippet}

{#snippet startForm()}
    <NotebookForm {services} ondone={started} onback={() => overlays.panel.close()} />
{/snippet}

{#if $restoring}
    <WaitingRepos {services} onlook={(id) => clone(id)} />
{:else if first && starting}
    <div class="step">
        <div class="column">
            <NotebookForm {services} ondone={started} onback={() => (starting = false)} />
        </div>
    </div>
{:else if first}
    <FirstStart
        onback={$waiting.length ? () => services.repos.waiting.open() : undefined}
        {picker}
        {failure}
        onstart={() => (starting = true)}
        onclone={() => clone()}
        onopen={openFolder}
    />
{:else if !first}
    <div class="repos" bind:this={view}>
        <div class="page">
            {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
            {#if !device}
                <div>
                    <PillButton kind="quiet" label="All settings" onclick={() => choose(null)}>
                        {#snippet children()}<Glyph name="back" />All settings{/snippet}
                    </PillButton>
                </div>
            {/if}
            {#if running}
                <div class="watched">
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
            {/if}
            {#each $repos.filter((repo) => visited.includes(repo.id)) as repo (repo.id)}
                {const here = $derived(!running && repo.id === notebook?.id)}
                <div class="sheet" hidden={!here}>
                    <RepoSettingsForm {services} {repo} shown={here} {active} />
                </div>
            {/each}
            {#if visitedDevice}
                <div class="sheet" hidden={!device}>
                    <DeviceSettings
                        {services}
                        {notebooks}
                        waiting={unfetched.length ? waitingRows : undefined}
                        shown={device && active}
                    />
                </div>
            {/if}
        </div>
    </div>
{/if}

{#snippet waitingRows()}
    <ul>
        {#each unfetched as repo (repo.id)}
            <WaitingRow {services} {repo} onlook={(id) => clone(id)} />
        {/each}
    </ul>
{/snippet}

{#snippet notebooks()}
    <div class="list">
        <SectionLabel text="Notebooks" inset />
        <ul>
            {#each $repos as repo (repo.id)}
                <RepoRow
                    {services}
                    {repo}
                    state={$sync[repo.id] ?? { kind: "Off" }}
                    selected={false}
                    onchoose={() => choose(repo.id)}
                />
            {/each}
            {#each others as entry (entry.id)}
                <CloneRow
                    job={entry}
                    selected={entry.id === running?.id}
                    onchoose={() => look(entry)}
                />
            {/each}
        </ul>
        <div class="add">
            <PillButton kind="quiet" onclick={startPanel}>
                {#snippet children()}<Glyph name="plus" />Start a notebook{/snippet}
            </PillButton>
            <PillButton kind="quiet" onclick={() => clone()}>
                {#snippet children()}<Glyph name="link" />Clone a notebook{/snippet}
            </PillButton>
            {#if picker}
                <PillButton kind="quiet" onclick={openFolder}>
                    {#snippet children()}<Glyph name="folder" />Open a folder{/snippet}
                </PillButton>
            {/if}
        </div>
    </div>
{/snippet}

<style>
    .step {
        height: 100%;
        overflow: auto;
        padding-top: var(--size-34);
    }

    /* The whole width scrolls, so that the scroll bar stands at the edge. */
    .column {
        height: 100%;
        max-width: var(--width-clone);
        margin: 0 auto;
    }

    .repos {
        height: 100%;
        overflow: auto;
        padding: var(--size-34) var(--size-30);
    }

    .page {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
        width: 100%;
        max-width: var(--width-page);
        margin: 0 auto;
    }

    .sheet {
        min-width: 0;
    }

    .list {
        display: flex;
        flex-direction: column;
        gap: var(--size-8);
        min-width: 0;
    }

    .watched {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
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
        .step {
            padding-top: var(--size-16);
        }

        .repos {
            padding: var(--size-16) var(--inset-phone);
        }
    }

    .failure {
        margin: 0;
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }
</style>
