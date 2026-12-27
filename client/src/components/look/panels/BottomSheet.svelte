<script lang="ts">
    import { onMount, untrack } from "svelte";
    import type { Snippet } from "svelte";
    import { FocusTrap } from "../../../js/app/overlay/FocusTrap";
    import { Sheet } from "../../../js/app/overlay/Sheet";

    interface Props {
        title?: string;
        // The name of the sheet when it has no title.
        label?: string;
        // Escape, the scrim and a drag down close the sheet.
        onclose?: () => void;
        children?: Snippet;
        // Under the sheet, for a keyboard.
        below?: Snippet;
    }
    let { title = "", label, onclose, children, below }: Props = $props();

    let sheet: HTMLDivElement;

    onMount(() => {
        const close = () => untrack(() => onclose)?.();
        const drag = new Sheet(sheet, close);
        const keys = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close();
        };
        document.addEventListener("keydown", keys, true);
        const first =
            sheet.querySelector<HTMLElement>("[autofocus]") ??
            sheet.querySelector<HTMLElement>(FocusTrap.FOCUSABLE) ??
            sheet;
        first.focus();
        return () => {
            drag.destroy();
            document.removeEventListener("keydown", keys, true);
        };
    });
</script>

<div class="bottom-sheet">
    <div class="scrim" role="presentation" data-scrim onclick={onclose}></div>
    <div
        class={["sheet", { keyboard: below }]}
        role="dialog"
        aria-modal="true"
        aria-label={title || label}
        tabindex="-1"
        bind:this={sheet}
    >
        <div class="strip" aria-hidden="true"><div class="handle"></div></div>
        {#if title}<div class="title">{title}</div>{/if}
        {@render children?.()}
    </div>
    {@render below?.()}
</div>

<style>
    .bottom-sheet {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    .scrim {
        flex: 1;
        min-height: var(--size-44);
        background: var(--color-scrim-look);
    }

    /* The corners of the sheet show the scrim behind them. */
    .sheet {
        position: relative;
        display: flex;
        flex: 0 1 auto;
        flex-direction: column;
        gap: var(--size-4);
        width: 100%;
        min-height: 0;
        padding: var(--size-10) var(--size-14) max(var(--size-30), env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
        overscroll-behavior: contain;
        border-radius: var(--radius-sheet-look) var(--radius-sheet-look) 0 0;
        background: var(--color-lift);
        box-shadow:
            var(--shadow-sheet-look),
            0 var(--radius-sheet-look) 0 var(--color-lift);
    }

    .keyboard {
        padding-bottom: var(--size-18);
    }

    /* It stays at the top of a sheet that scrolls. What is under it still takes a tap. */
    .strip {
        position: sticky;
        z-index: var(--layer-handle);
        top: calc(-1 * var(--size-10));
        display: flex;
        flex: none;
        justify-content: center;
        align-items: flex-start;
        height: var(--size-44);
        margin-top: calc(-1 * var(--size-10));
        margin-bottom: calc(var(--size-10) + var(--size-5) - var(--size-44));
        padding-top: var(--size-10);
        pointer-events: none;
    }

    /* The content scrolls away behind the handle, not through it. */
    .strip::before {
        position: absolute;
        inset: 0 0 auto;
        height: calc(var(--size-10) + var(--size-5) + var(--size-4));
        background: var(--color-lift);
        content: "";
        /* A row that it hides must not take a tap. */
        pointer-events: auto;
    }

    .handle {
        position: relative;
        width: var(--size-38);
        height: var(--size-5);
        border-radius: var(--size-5);
        background: var(--color-quiet);
        opacity: var(--opacity-disabled);
    }

    .title {
        flex: none;
        padding: var(--size-12) 0 var(--size-8) var(--size-10);
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
        line-height: var(--size-26);
        letter-spacing: var(--tracking-section);
        overflow-wrap: anywhere;
    }

    /* The rows of a sheet lie on the lift ground, so their steps go one higher. */
    @media (hover: hover) {
        .sheet :global([role="treeitem"]:hover),
        .sheet :global([role="menuitem"]:hover) {
            background: var(--color-hair);
        }
    }
</style>
