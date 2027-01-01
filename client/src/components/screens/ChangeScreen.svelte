<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { get, readable } from "svelte/store";
    import { HistoryChangeManager } from "../../js/app/HistoryChangeManager";
    import ArtifactFrame from "../artifact/ArtifactFrame.svelte";
    import { NoteWidth } from "../look/frames/NoteWidth";
    import NoteText from "../look/panels/NoteText.svelte";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ScreenContext } from "../shell/ScreenContext";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import { TabState } from "../shell/TabState";
    import type { TabTarget } from "../shell/TabTarget";
    import { HistoryText } from "../sync/HistoryText";
    import ChangeText from "../versions/ChangeText.svelte";
    import { VersionWords } from "../versions/VersionWords";
    import ChangePictures from "../sync/ChangePictures.svelte";

    interface Props {
        repoId: string;
        path: string;
        // The id of the sync.
        entry?: string;
        // The old version that is open, or none for the change itself.
        side?: "before" | "after";
        active: boolean;
        shown?: boolean;
    }
    // The window keys this by all of these but `active` and `shown`.
    let { repoId, path, entry = "", side, active, shown: onScreen = active }: Props = $props();

    const services = ShellContext.use();
    const context = ScreenContext.use();
    const { api, events, tabs, overlays } = services;
    const phone = PhoneContext.find();
    const smallStore = phone?.small ?? readable(false);
    const { repos } = services.repos;
    const target: TabTarget = untrack(() => ({ kind: "change", repoId, path, entry }));
    const repo = target.repoId;
    const file = target.path!;
    const manager = new HistoryChangeManager(
        api,
        events,
        repo,
        file,
        target.entry!,
        () => services.flushes.flushRepo(repo),
        (message, action) => overlays.toast.show(message, action),
    );
    const { change, sync, failed, busy } = manager;
    const { value: width } = NoteWidth;

    void manager.start();
    onDestroy(() => manager.cleanup());

    $effect(() => {
        const visible = onScreen;
        untrack(() => manager.show(visible));
    });

    const small = $derived($smallStore);
    const note = HistoryText.kind(file) === "note";
    const name = TabLook.name(file);
    const notebook = $derived(
        $repos.length > 1 ? $repos.find((one) => one.id === repo)?.name : undefined,
    );
    const when = $derived(
        $sync
            ? [VersionWords.when($sync.at_ms, Date.now()), $sync.device].filter(Boolean).join(", ")
            : "",
    );
    const line = $derived(
        side ? [side === "before" ? "Before" : "After", when].filter(Boolean).join(", ") : when,
    );
    const before = $derived($change?.before ?? null);
    const past = $derived(side === "before" ? before : ($change?.after ?? null));
    const listed = $derived($sync?.files.find((one) => one.path === file));
    // A new name with the same content. Without the list of syncs, only the words of a note tell.
    const renamed = $derived(
        !!before &&
            ($sync
                ? listed?.change === "Renamed" && listed.lines === 0
                : before.path !== file &&
                  !!$change?.text?.parts.every((part) => part.change === "Same")),
    );
    const bring = $derived(
        !side && !$failed && before && !renamed
            ? `Bring back the old ${note ? "text" : "page"}`
            : null,
    );
    const open = $derived(!side && $change?.present ? (note ? "Open note" : "Open page") : null);
    const fixed = $derived(note && $width.choice === "fixed");

    function openFile(): void {
        void tabs.open({ kind: note ? "note" : "artifact", repoId: repo, path: file });
    }

    function openVersion(which: "before" | "after"): void {
        void tabs.open({ ...target, side: which });
    }

    // From a version to the pictures, and from those to the history.
    function back(): void {
        if (phone?.narrow) {
            void phone.back();
            return;
        }
        const tab = get(tabs.state).tabs.find((one) => one.id === context.tabId);
        const under: TabTarget = side ? target : { kind: "history", repoId: repo };
        if (TabState.same(tab?.history[tab.index - 1] ?? null, under)) void tabs.back();
        else void tabs.open(under, { replace: true });
    }

    function more(event: MouseEvent): void {
        overlays.contextMenu.open(event, name, [
            { label: open!, icon: note ? "note" : "artifact", pick: openFile },
        ]);
    }
</script>

{#snippet unread()}
    <p class="failure" role="alert">Could not read this change.</p>
    <div class="retry">
        <PillButton kind="quiet" label="Try again" onclick={() => void manager.load()} />
    </div>
{/snippet}

{#snippet head()}
    <div class="head">
        <RoundButton aria-label="Back" onclick={back}>
            {#snippet icon()}<Glyph name="back" color="currentColor" />{/snippet}
        </RoundButton>
        <div class="about">
            <p class="name">Sync history</p>
            <p>{line}</p>
        </div>
        {#if open}<PillButton kind="quiet" label={open} onclick={openFile} />{/if}
        {#if bring}
            <PillButton
                kind="quiet"
                label={bring}
                disabled={$busy}
                onclick={() => void manager.bringBack()}
            />
        {/if}
    </div>
{/snippet}

{#snippet pictures()}
    {#if $change}
        <ChangePictures
            {api}
            repoId={repo}
            {before}
            after={$change.after}
            shown={onScreen}
            {small}
            onopen={openVersion}
        />
    {/if}
{/snippet}

<div class={["change-screen", { small, note }]}>
    {#if small}
        <div class="bar" {@attach services.drag?.bar}>
            <PhoneTop title={name} {line} onback={back} onmore={open ? more : undefined} />
        </div>
    {/if}
    {#if side}
        {#if !small}{@render head()}{/if}
        <div class="page">
            {#if $failed || ($change && !past)}
                <div class="column">{@render unread()}</div>
            {:else if past}
                <ArtifactFrame repoId={repo} path={past.path} mode="tab" {past} active={onScreen} />
            {/if}
        </div>
    {:else}
        <div class="scroll">
            {#if !small}{@render head()}{/if}
            <div
                class="column"
                style:max-width={fixed ? `calc(${$width.px}px + 2 * var(--inset))` : null}
                style:margin-inline={fixed ? "auto" : null}
            >
                {#if $failed}
                    {@render unread()}
                {:else if renamed}
                    <NoteText title={name} folder={TabLook.folders(file)} {notebook}>
                        <p>Only the name changed.</p>
                    </NoteText>
                {:else if $change?.text}
                    <ChangeText
                        {api}
                        repoId={repo}
                        path={file}
                        notebook={small ? undefined : notebook}
                        parts={$change.text.parts}
                    />
                {:else if small}
                    {@render pictures()}
                {:else if $change}
                    <NoteText title={name} folder={TabLook.folders(file)} {notebook}>
                        {@render pictures()}
                    </NoteText>
                {/if}
            </div>
        </div>
        {#if small && bring}
            <div class="foot">
                <PillButton
                    kind="quiet"
                    label={bring}
                    disabled={$busy}
                    onclick={() => void manager.bringBack()}
                />
            </div>
        {/if}
    {/if}
</div>

<style>
    .change-screen {
        --inset: var(--inset-note);
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
        min-height: 0;
        container: sync-change / inline-size;
        background: var(--color-surface);
    }

    .bar {
        display: flex;
        flex: none;
        padding: 0 var(--inset-phone);
    }

    .scroll {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding-bottom: var(--size-48);
    }

    .page {
        flex: 1;
        min-height: 0;
    }

    .head {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-12);
        padding: var(--size-30) var(--inset) 0;
    }

    .about {
        flex: 1;
        min-width: var(--size-200);
    }

    /* An opened version starts right below the bar. */
    .head:has(+ .page) {
        padding-bottom: var(--size-16);
    }

    p {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-15);
        line-height: var(--leading-24);
    }

    .column {
        max-width: calc(var(--width-page) * 1.4 + 2 * var(--inset));
        padding: var(--size-34) var(--inset) 0;
    }

    /* As beside the text of a note. */
    .note .column {
        max-width: calc(var(--width-page) + 2 * var(--inset));
    }

    .failure {
        color: var(--color-clay);
    }

    .retry {
        display: flex;
        padding-top: var(--size-14);
    }

    .small .column {
        padding: var(--size-12) var(--inset-phone) 0;
    }

    .foot {
        display: flex;
        flex: none;
        flex-direction: column;
        padding: var(--size-18) var(--inset-phone) max(var(--size-24), var(--inset-bottom));
        background: var(--color-group);
    }

    .foot :global(.pill) {
        width: 100%;
    }

    @container sync-change (max-width: 871.98px) {
        .head,
        .column {
            --inset: var(--inset-note-tablet);
        }
    }
</style>
