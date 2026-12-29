<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { onDestroy, onMount, untrack } from "svelte";
    import { get } from "svelte/store";
    import type { ArtifactItem } from "../../js/bindings";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ShellContext } from "../shell/ShellContext";
    import { TargetKinds } from "../shell/TargetKinds";
    import { ArtifactSets } from "./ArtifactSets";
    import { SetStepMemory } from "./SetStepMemory";

    // The way to the next and the previous file of a set, under a file that was opened from it.
    interface Props {
        repoId: string;
        path: string;
        set: string;
        active: boolean;
    }
    let { repoId, path, set, active }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find();
    // The list of the step before, so that the row is there while this file loads.
    let files = $state.raw<ArtifactItem[]>(untrack(() => SetStepMemory.list(services.api, repoId)));
    let row = $state<HTMLDivElement>();
    // A PDF file opens outside Folium, so the steps pass over it.
    const order = $derived(
        ArtifactSets.order(set, ArtifactSets.inside(files, set)).filter(
            (file) => TargetKinds.of(file.kind) !== null,
        ),
    );
    const at = $derived(order.findIndex((file) => file.path === path));

    async function read(): Promise<void> {
        try {
            files = await services.api.listArtifacts(repoId);
            SetStepMemory.keep(services.api, repoId, files);
        } catch {
            await warn("the files of a set were not read", { repo_id: repoId });
        }
    }

    let unlisten: (() => void) | null = null;
    let gone = false;
    void read();
    void services.events
        .onRepoChanged((changed) => {
            if (changed.repo_id === repoId && changed.paths.some((one) => !one.endsWith(".md"))) {
                void read();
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

    onMount(() => {
        const button = SetStepMemory.take(services.api, path);
        if (!button) return;
        // A narrow window takes the focus away when its new place draws, so this comes after.
        const later = setTimeout(() => {
            const wanted = row?.querySelector<HTMLButtonElement>(`[aria-label="${button}"]`);
            const other = row?.querySelector<HTMLButtonElement>("button:not(:disabled)");
            (wanted?.disabled ? other : wanted)?.focus();
        });
        return () => clearTimeout(later);
    });

    function step(by: number): void {
        const next = at < 0 ? undefined : order[at + by];
        const kind = next && TargetKinds.of(next.kind);
        if (!next || !kind) return;
        const focused = document.activeElement;
        const button = row?.contains(focused) ? focused?.getAttribute("aria-label") : null;
        if (button) SetStepMemory.hold(services.api, next.path, button);
        const target = { kind, repoId, path: next.path, set };
        if (phone) void phone.swap(target);
        else void services.tabs.open(target, { replace: true });
    }

    function keys(event: KeyboardEvent): void {
        const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (!by || !active || at < 0 || event.defaultPrevented) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        // A field and what lies over the screen have their own use for the arrows.
        const { menu, question, panel } = services.overlays.store;
        if (get(menu) || get(question) || get(panel)) return;
        const on = event.target as Element | null;
        if (on?.closest?.("input, textarea, select, [contenteditable]")) return;
        event.preventDefault();
        step(by);
    }
</script>

<svelte:window onkeydown={keys} />

{#if at >= 0}
    <div class="steps" data-bar={active ? "steps" : undefined} bind:this={row}>
        <RoundButton aria-label="Previous" disabled={at === 0} onclick={() => step(-1)}>
            {#snippet icon()}<Glyph name="back" color="currentColor" />{/snippet}
        </RoundButton>
        <span class="count">{at + 1} of {order.length}</span>
        <RoundButton aria-label="Next" disabled={at === order.length - 1} onclick={() => step(1)}>
            {#snippet icon()}<Glyph name="forward" color="currentColor" />{/snippet}
        </RoundButton>
    </div>
{/if}

<style>
    .steps {
        --round-size: var(--size-44);
        --glyph-size: var(--size-18);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: var(--size-14);
        padding: var(--size-8) var(--size-12) max(var(--size-8), var(--inset-bottom));
    }

    .steps :global(button:disabled) {
        color: var(--color-quiet);
        opacity: 0.45;
    }

    .count {
        min-width: var(--size-76);
        color: var(--color-quiet);
        font-size: var(--type-13);
        font-variant-numeric: tabular-nums;
        line-height: var(--leading-20);
        text-align: center;
    }
</style>
