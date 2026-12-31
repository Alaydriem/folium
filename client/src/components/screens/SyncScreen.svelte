<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { SyncManager } from "../../js/app/SyncManager";
    import type { DeletionAnswer } from "../../js/bindings";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { ScreenContext } from "../shell/ScreenContext";
    import { ShellContext } from "../shell/ShellContext";
    import ConflictCard from "../sync/ConflictCard.svelte";
    import DeletionCard from "../sync/DeletionCard.svelte";
    import HiddenList from "../sync/HiddenList.svelte";
    import { SyncText } from "../sync/SyncText";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    let { repoId, active, shown: onScreen = active }: Props = $props();

    const services = ShellContext.use();
    const context = ScreenContext.use();
    const repo = untrack(() => repoId);
    const manager = new SyncManager(services.api, services.events, repo, () =>
        services.flushes.flushRepo(repo),
    );
    const { state: sync, waiting, hidden, busy, failure } = manager;
    const { repos, paused } = services.repos;

    let now = $state(Date.now());
    let name = $state("");
    let email = $state("");
    let token = $state("");

    // With one repo there is no doubt which one this is.
    const title = $derived(
        $repos.length > 1 ? $repos.find((entry) => entry.id === repo)?.name : undefined,
    );
    const known = $derived($repos.some((entry) => entry.id === repo));
    const headline = $derived($sync && !$waiting ? SyncText.headline($sync, now) : null);
    const needsToken = $derived($sync?.kind === "Failed" && $sync.needs_token);
    // With no address there is nothing to send yet.
    const local = $derived($sync?.kind === "Idle" && $sync.local);

    void manager.start();
    onDestroy(() => manager.cleanup());

    // Looking for hidden notes reads the whole repo, so it waits until the tab is shown.
    $effect(() => {
        if (!onScreen) return;
        untrack(() => void manager.loadHidden());
        now = Date.now();
        const timer = setInterval(() => (now = Date.now()), 30_000);
        return () => clearInterval(timer);
    });

    async function answer(choice: DeletionAnswer): Promise<void> {
        const sent = await manager.answerDeletions(choice);
        if (sent && choice === "Later") await services.tabs.close(context.tabId);
    }

    function history(): void {
        void services.tabs.open({ kind: "history", repoId: repo }, { newTab: true });
    }
</script>

<div class="sync-tab">
    <div class="column">
        {#if title}<p class="repo">{title}</p>{/if}
        {#if $failure}<p class="failure" role="alert">{$failure}</p>{/if}
        {#if $waiting}
            {#each $waiting.conflicts as conflict (conflict.path)}
                <ConflictCard
                    {conflict}
                    busy={$busy}
                    onanswer={(choice) => manager.answerConflict(conflict.path, choice)}
                />
            {/each}
            {#if $waiting.deletions}
                <DeletionCard question={$waiting.deletions} busy={$busy} onanswer={answer} />
            {/if}
            {#if $waiting.author_missing}
                <form
                    onsubmit={(event) => {
                        event.preventDefault();
                        void manager.saveAuthor(name.trim(), email.trim());
                    }}
                >
                    <h1>Git needs your name and email</h1>
                    <InputField bind:value={name} placeholder="Name">
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                    <InputField kind="email" bind:value={email} placeholder="Email">
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                    <div>
                        <PillButton
                            type="submit"
                            label="Save"
                            disabled={$busy || !name.trim() || !email.trim()}
                        />
                    </div>
                </form>
            {/if}
        {:else if headline}
            <section class="rest">
                <h1>{headline.title}</h1>
                {#if headline.message}<p>{headline.message}</p>{/if}
                {#if needsToken}
                    <InputField bind:value={token} type="password" placeholder="Token">
                        {#snippet icon()}<Glyph name="lock" />{/snippet}
                    </InputField>
                    <div>
                        <PillButton
                            label="Save token"
                            disabled={$busy || !token}
                            onclick={async () => {
                                if (await manager.saveToken(token)) token = "";
                            }}
                        />
                    </div>
                {/if}
            </section>
        {/if}
        {#if $paused && $sync && $sync.kind !== "Off"}
            <p>
                Sync of all notebooks is off on this device. Your answers are kept and sent when you
                turn it on again.
            </p>
        {/if}
        {#if $sync && known}
            <div class="actions">
                {#if $sync.kind === "Off"}
                    <PillButton
                        label="Notebook settings"
                        onclick={() => services.openSettings(repo)}
                    />
                {:else if !$waiting && $sync.kind !== "Running"}
                    {#if local}
                        <PillButton label="Set up sync" onclick={() => services.setUpSync(repo)} />
                    {/if}
                    <PillButton
                        kind={local ? "quiet" : "main"}
                        label="Sync now"
                        disabled={$busy || $paused}
                        onclick={() => manager.syncNow()}
                    >
                        {#snippet children()}<Glyph name="sync" />Sync now{/snippet}
                    </PillButton>
                {/if}
                {#if $paused && $sync.kind !== "Off"}
                    <PillButton
                        kind="quiet"
                        label="Open settings"
                        onclick={() => services.openSettings(null, "sync")}
                    />
                {/if}
                <PillButton kind="quiet" onclick={history}>
                    {#snippet children()}<Glyph name="clock" />Sync history{/snippet}
                </PillButton>
            </div>
        {/if}
        {#if $hidden.length > 0}
            <HiddenList
                groups={$hidden}
                busy={$busy}
                onkeep={(folder) => manager.keepHidden(folder)}
            />
        {/if}
    </div>
</div>

<style>
    .sync-tab {
        height: 100%;
        overflow: auto;
        padding: var(--size-34) var(--size-30);
    }

    .column {
        display: flex;
        flex-direction: column;
        gap: var(--size-32);
        max-width: calc(var(--width-page) + var(--size-200));
        margin: 0 auto;
    }

    .rest,
    form {
        display: flex;
        flex-direction: column;
        gap: var(--size-14);
    }

    h1 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-24);
        font-weight: 700;
        line-height: var(--size-32);
    }

    p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-15);
        line-height: var(--leading-22);
        overflow-wrap: anywhere;
    }

    .repo {
        color: var(--color-ink);
        font-weight: 700;
    }

    .failure {
        color: var(--color-clay);
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--size-10);
    }

    @container folium (max-width: 559.98px) {
        .sync-tab {
            padding: var(--size-16) var(--inset-phone);
        }
    }
</style>
