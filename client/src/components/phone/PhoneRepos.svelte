<script lang="ts">
    import { SyncLook } from "../look/parts/SyncLook";
    import BottomSheet from "../look/panels/BottomSheet.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { RepoMark } from "../shell/RepoMark";
    import { ShellContext } from "../shell/ShellContext";

    interface Props {
        onclose: () => void;
    }
    let { onclose }: Props = $props();

    const services = ShellContext.use();
    const { repos, current, sync } = services.repos;
    const now = Date.now();

    function choose(repoId: string): void {
        onclose();
        void services.repos.select(repoId);
    }

    // The screen of the repos shows the settings of the chosen one.
    async function manage(repoId?: string): Promise<void> {
        onclose();
        if (repoId) await services.repos.select(repoId);
        await services.tabs.reveal({ kind: "repos", repoId: "" });
    }
</script>

<div class="over">
    <BottomSheet title="Repos" {onclose}>
        <ul>
            {#each $repos as repo (repo.id)}
                {const state = $derived($sync[repo.id] ?? { kind: "Off" as const })}
                <li class={{ chosen: repo.id === $current }}>
                    <button
                        type="button"
                        class="choose"
                        aria-current={repo.id === $current}
                        onclick={() => choose(repo.id)}
                    >
                        <span class="mark" style:background={RepoMark.of(repo.settings.color)}
                        ></span>
                        <span class="words">
                            <span class="name">{repo.name}</span>
                            <span class={["state", new SyncLook(state, now).tone]}>
                                {repo.missing ? "Folder not found" : new SyncLook(state, now).label}
                            </span>
                        </span>
                    </button>
                    <RoundButton
                        aria-label="Settings of {repo.name}"
                        onclick={() => manage(repo.id)}
                    >
                        {#snippet icon()}<Glyph name="settings" />{/snippet}
                    </RoundButton>
                </li>
            {/each}
        </ul>
        <div class="add">
            <PillButton kind="quiet" on="lift" onclick={() => manage()}>
                {#snippet children()}<Glyph name="plus" />Add a repo{/snippet}
            </PillButton>
        </div>
    </BottomSheet>
</div>

<style>
    .over {
        position: fixed;
        inset: 0;
        z-index: var(--layer-menu);
    }

    ul {
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        --round-size: var(--size-44);
        display: flex;
        align-items: center;
        padding-right: var(--size-6);
        border-radius: var(--radius-card);
    }

    .chosen {
        background: var(--color-accent-wash);
    }

    .choose {
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--size-14);
        min-width: 0;
        min-height: var(--size-touch);
        padding: var(--size-10) var(--size-13);
    }

    .mark {
        flex: none;
        width: var(--size-24);
        height: var(--size-24);
        border-radius: var(--size-20) var(--size-20) var(--size-20) var(--size-4);
    }

    .words {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .name {
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-16);
        font-weight: 700;
        line-height: var(--leading-24);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .state {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .ok {
        color: var(--color-leaf);
    }

    .warn {
        color: var(--color-sun);
    }

    .add {
        display: flex;
        justify-content: center;
        padding-top: var(--size-12);
    }
</style>
