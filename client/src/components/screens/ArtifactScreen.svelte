<script lang="ts">
    import { onDestroy } from "svelte";
    import PlatformDetector from "../../js/app/utils/PlatformDetector";
    import ArtifactFrame from "../artifact/ArtifactFrame.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { PageChange } from "../library/PageChange";
    import ScreenBar from "../library/ScreenBar.svelte";
    import SetSteps from "../library/SetSteps.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ShellContext } from "../shell/ShellContext";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        set?: string;
    }
    let { repoId, path, set, active }: Props = $props();

    const services = ShellContext.use();
    // The frame loads again when one of its props is set. These pass on only a new value.
    const repo = $derived(repoId);
    const page = $derived(path);
    // Said only where the network block is proven, and only while it holds the page.
    let proven = $state(false);
    void new PlatformDetector().isWindows().then((windows) => (proven = windows));
    let sealed = $state(false);

    // A new number makes a new frame, which loads the page again.
    let version = $state(0);
    let stale = $state(false);
    let full = $state(false);
    const phone = PhoneContext.find();
    // The way back of a phone leaves the full screen first.
    $effect(() => {
        if (full && active) return phone?.over(() => (full = false));
    });

    function reload(): void {
        stale = false;
        version += 1;
    }

    // A page that is hidden has no size, so it loads again when it shows.
    $effect(() => {
        if (active && stale) reload();
    });

    let unlisten: (() => void) | null = null;
    let gone = false;
    void services.events
        .onRepoChanged((changed) => {
            if (changed.repo_id === repoId && PageChange.affects(path, changed.paths)) {
                stale = true;
            }
        })
        .then((stop) => {
            if (gone) stop();
            else unlisten = stop;
        });
    onDestroy(() => {
        gone = true;
        unlisten?.();
    });
</script>

<svelte:window
    onkeydown={(event) => {
        if (event.key === "Escape" && active && full) full = false;
    }}
/>

<div class={["artifact-screen", { full }]}>
    {#if !full}
        <ScreenBar {repoId} {path}>
            {#snippet status()}
                {#if proven && sealed}
                    <span class="closed"><Glyph name="lock" />No internet access</span>
                {/if}
            {/snippet}
            <RoundButton aria-label="Reload" onclick={reload}>
                {#snippet icon()}<Glyph name="sync" />{/snippet}
            </RoundButton>
            <RoundButton aria-label="Full screen" onclick={() => (full = true)}>
                {#snippet icon()}<Glyph name="expand" />{/snippet}
            </RoundButton>
        </ScreenBar>
    {/if}
    <div class="page">
        {#key version}
            <ArtifactFrame
                repoId={repo}
                path={page}
                mode="tab"
                {active}
                onaccess={(access) => (sealed = !!access && !access.external && !access.restart)}
            />
        {/key}
    </div>
    {#if set && !full}<SetSteps {repoId} {path} {set} {active} />{/if}
    {#if full}
        <div class="leave">
            <PillButton label="Exit full screen" kind="quiet" onclick={() => (full = false)} />
        </div>
    {/if}
</div>

<style>
    .artifact-screen {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--color-surface);
    }

    /* Only the style changes, so the page keeps its state. */
    .full {
        position: fixed;
        inset: 0;
        z-index: 4;
    }

    .page {
        flex: 1;
        min-height: 0;
    }

    .closed {
        --glyph-size: var(--size-16);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-7);
        padding-right: var(--size-8);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .closed :global(svg) {
        color: var(--color-leaf);
    }

    .leave {
        position: absolute;
        top: calc(var(--size-12) + var(--inset-top));
        left: calc(var(--size-12) + var(--inset-left));
    }

    @container folium (max-width: 559.98px) {
        .closed {
            display: none;
        }
    }
</style>
