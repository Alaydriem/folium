<script lang="ts">
    import { tick } from "svelte";
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        sidebarOpen?: boolean;
        canBack?: boolean;
        canForward?: boolean;
        // Off where the system draws its own.
        windowButtons?: boolean;
        // Leaves room for the window buttons of a Mac, when no side panel lies left of the bar.
        mac?: boolean;
        // The ids of the tab buttons, in order.
        tabIds?: string[];
        // The id of the chosen tab, which comes into view.
        active?: string;
        ontoggle?: () => void;
        onback?: () => void;
        onforward?: () => void;
        onnew?: () => void;
        onclosetab?: (id: string) => unknown;
        onminimize?: () => void;
        onmaximize?: () => void;
        onclosewindow?: () => void;
        // The tabs, one PageTab each.
        children?: Snippet;
        // At the right end of the row, such as the button that opens the relations.
        end?: Snippet;
    }
    let {
        sidebarOpen = true,
        canBack = false,
        canForward = false,
        windowButtons = true,
        mac = false,
        tabIds = [],
        active,
        ontoggle,
        onback,
        onforward,
        onnew,
        onclosetab,
        onminimize,
        onmaximize,
        onclosewindow,
        children,
        end,
    }: Props = $props();

    const controls = [
        { label: "Minimize", path: "M1 6h10", run: () => onminimize?.() },
        { label: "Maximize", path: "M1.5 1.5h9v9h-9z", run: () => onmaximize?.() },
        { label: "Close window", path: "M1 1l10 10M11 1L1 11", run: () => onclosewindow?.() },
    ];

    let strip: HTMLDivElement;
    let width = $state(0);

    function tabs(): HTMLElement[] {
        return [...strip.querySelectorAll<HTMLElement>('[role="tab"]')];
    }

    let before = $state(false);
    let after = $state(false);

    // Says on which sides tabs lie out of view.
    function measure(): void {
        before = strip.scrollLeft > 1;
        after = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
    }

    // A wheel turns up and down, and the tabs lie side by side.
    function wheel(event: WheelEvent): void {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) strip.scrollLeft += event.deltaY;
    }

    async function keys(event: KeyboardEvent): Promise<void> {
        const tab = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
        if (!tab || event.defaultPrevented || event.altKey) return;
        const list = tabs();
        const at = list.indexOf(tab);
        let next: number | null = null;
        if (event.key === "ArrowRight") next = (at + 1) % list.length;
        else if (event.key === "ArrowLeft") next = (at - 1 + list.length) % list.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = list.length - 1;
        else if (event.key === "Delete") {
            event.preventDefault();
            await onclosetab?.(tab.id);
            await tick();
            strip.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
            return;
        }
        if (next === null) return;
        event.preventDefault();
        list[next].focus();
        list[next].click();
    }

    $effect(() => {
        const id = active;
        void [tabIds, width];
        if (!id) return;
        void tick().then(() => {
            strip
                ?.querySelector(`[id="${CSS.escape(id)}"]`)
                // The whole tab, so that its close button comes into view too.
                ?.parentElement?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
            if (strip) measure();
        });
    });
</script>

<div class={["bar", { mac }]} data-tauri-drag-region>
    <RoundButton aria-label="Sidebar" aria-pressed={sidebarOpen} onclick={ontoggle}>
        {#snippet icon()}<Glyph name="sidebar" color="var(--color-quiet)" />{/snippet}
    </RoundButton>
    <RoundButton aria-label="Back" disabled={!canBack} onclick={onback}>
        {#snippet icon()}<Glyph name="back" />{/snippet}
    </RoundButton>
    <RoundButton aria-label="Forward" disabled={!canForward} onclick={onforward}>
        {#snippet icon()}<Glyph name="forward" />{/snippet}
    </RoundButton>
    <!-- The close buttons sit beside the tabs, so the list owns the tabs by their ids. -->
    <div role="tablist" aria-label="Tabs" aria-owns={tabIds.join(" ")}></div>
    <div
        class={["strip", { before, after }]}
        onscroll={measure}
        role="presentation"
        bind:this={strip}
        bind:clientWidth={width}
        onwheel={wheel}
        onkeydown={keys}
    >
        {@render children?.()}
    </div>
    <RoundButton aria-label="New tab" onclick={onnew}>
        {#snippet icon()}<Glyph name="plus" color="var(--color-quiet)" />{/snippet}
    </RoundButton>
    <div class="space" data-tauri-drag-region></div>
    {@render end?.()}
    {#if windowButtons}
        <div class="controls">
            {#each controls as control (control.label)}
                <button
                    type="button"
                    class="control"
                    aria-label={control.label}
                    onclick={control.run}
                >
                    <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
                        <path d={control.path} />
                    </svg>
                </button>
            {/each}
        </div>
    {/if}
</div>

<style>
    .bar {
        --round-size: var(--size-28);
        --glyph-size: var(--size-17);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-4);
        width: 100%;
        min-width: 0;
        height: var(--size-50);
        padding: 0 var(--size-6) 0 var(--size-4);
    }

    .mac {
        padding-left: var(--size-76);
    }

    /* The tabs take the room of their names, and scroll when there are more than fit. */
    .strip {
        display: flex;
        flex: 0 1 auto;
        align-items: center;
        gap: var(--size-12);
        min-width: 0;
        height: 100%;
        padding: 0 var(--size-4);
        overflow-x: auto;
        overflow-y: hidden;
        scroll-padding-inline: var(--size-24);
        scrollbar-width: none;
    }

    /* A side with more tabs fades out. */
    .before {
        mask-image: linear-gradient(to right, transparent, var(--color-ink) var(--size-24));
    }

    .after {
        mask-image: linear-gradient(to left, transparent, var(--color-ink) var(--size-24));
    }

    .before.after {
        mask-image: linear-gradient(
            to right,
            transparent,
            var(--color-ink) var(--size-24),
            var(--color-ink) calc(100% - var(--size-24)),
            transparent
        );
    }

    /* A touch screen goes forward by the key or the gesture. */
    @media (pointer: coarse) {
        .bar > :global([aria-label="Forward"]) {
            display: none;
        }
    }

    .space {
        flex: 1;
        align-self: stretch;
        min-width: var(--size-10);
    }

    .controls {
        display: flex;
        flex: none;
    }

    .control {
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--size-40);
        height: var(--size-32);
        border-radius: var(--radius-row);
        color: var(--color-quiet);
    }

    .control svg {
        width: var(--size-12);
        height: var(--size-12);
        stroke: currentColor;
        stroke-width: 1.2;
    }

    @media (hover: hover) {
        .control:hover {
            background: var(--color-lift);
            color: var(--color-ink);
        }
    }

    .control:active {
        background: var(--color-hair);
    }

    @media (pointer: coarse) {
        .control {
            width: var(--size-touch);
            height: var(--size-touch);
        }
    }
</style>
