<script lang="ts">
    import { onMount } from "svelte";
    import { FocusTrap } from "../../js/app/overlay/FocusTrap";
    import { Modal } from "../../js/app/overlay/Modal";
    import type { PanelState } from "../../js/app/overlay/PanelState";

    interface Props {
        panel: PanelState;
        close: () => void;
    }
    let { panel, close }: Props = $props();

    let surface: HTMLDivElement;
    let pressedOutside = false;

    const at = $derived(panel.sheet ? undefined : panel.point);

    // A card at a point stays inside the window.
    function place(card: HTMLElement): void {
        if (!at) return;
        const room = card.parentElement!.getBoundingClientRect();
        const edge = 12;
        const left = Math.min(at.x - room.left, room.width - card.offsetWidth - edge);
        const top = Math.min(at.y - room.top, room.height - card.offsetHeight - edge);
        card.style.left = `${Math.max(edge, left)}px`;
        card.style.top = `${Math.max(edge, top)}px`;
    }

    onMount(() => {
        place(surface);
        const first =
            surface.querySelector<HTMLElement>("[autofocus]") ??
            surface.querySelector<HTMLElement>(FocusTrap.FOCUSABLE) ??
            surface;
        const modal = new Modal(surface, first, close);
        return () => modal.destroy();
    });
</script>

<div
    class={[
        "scrim",
        { full: panel.sheet, pointed: !!at, bare: panel.bare, page: panel.page, ask: panel.ask },
    ]}
    role="presentation"
    data-scrim
    onpointerdown={(e) => (pressedOutside = e.target === e.currentTarget)}
    onclick={(e) => {
        if (pressedOutside && e.target === e.currentTarget) close();
    }}
>
    <div
        class="surface"
        style:width={panel.sheet ? undefined : panel.width}
        role="dialog"
        aria-modal="true"
        aria-label={panel.label}
        tabindex="-1"
        bind:this={surface}
    >
        {@render panel.content()}
    </div>
</div>

<style>
    .scrim {
        position: absolute;
        inset: 0;
        z-index: var(--layer-dialog);
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding: var(--panel-top) var(--size-12) var(--size-12);
        background: var(--color-scrim-look);
    }

    .surface {
        display: flex;
        flex-direction: column;
        width: var(--width-panel);
        max-width: 100%;
        max-height: 100%;
        overflow: auto;
        border-radius: var(--radius-search);
        background: var(--color-surface);
        box-shadow: var(--shadow-float);
        color: var(--color-ink);
        animation: appear var(--motion-fast) var(--motion-ease);
    }

    /* The content has its own card, so this one is bare and the page stays in view. */
    .pointed {
        padding: 0;
        background: transparent;
    }

    .pointed .surface {
        position: absolute;
        width: auto;
        overflow: visible;
        background: transparent;
        box-shadow: none;
    }

    .bare:not(.full) .surface {
        width: auto;
        overflow: visible;
        background: transparent;
        box-shadow: none;
    }

    .full {
        padding: 0;
    }

    .full .surface {
        width: 100%;
        height: 100%;
        padding: var(--inset-top) 0 var(--inset-bottom);
        border-radius: 0;
        background: var(--color-base);
        box-shadow: none;
    }

    /* The content is a card by itself, and the page stays in view around it. */
    .scrim.ask {
        align-items: center;
        padding: var(--size-12);
    }

    .ask .surface {
        width: auto;
        height: auto;
        padding: 0;
        overflow: visible;
        border-radius: 0;
        background: transparent;
        box-shadow: none;
    }

    .ask.full {
        align-items: flex-end;
        padding: 0;
    }

    .ask.full .surface {
        width: 100%;
    }

    @container folium (max-width: 559.98px) {
        .page {
            padding: 0;
        }

        .page .surface {
            width: 100% !important;
            height: 100%;
            padding: var(--inset-top) 0 var(--inset-bottom);
            border-radius: 0;
            background: var(--color-base);
            box-shadow: none;
        }
    }

    @keyframes appear {
        from {
            opacity: 0;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .surface {
            animation: none;
        }
    }
</style>
