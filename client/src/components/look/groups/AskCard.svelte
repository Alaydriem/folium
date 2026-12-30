<script lang="ts">
    import { onMount, untrack } from "svelte";
    import type { Snippet } from "svelte";
    import type { HTMLAttributes } from "svelte/elements";
    import { FocusTrap } from "../../../js/app/overlay/FocusTrap";
    import { Modal } from "../../../js/app/overlay/Modal";
    import PillButton from "../parts/PillButton.svelte";

    interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
        title: string;
        text?: string;
        // "none" where what holds the card is the dialog for a screen reader already.
        role?: "dialog" | "alertdialog" | "none";
        // Given when the card holds the focus and Escape itself. Without it the holder does that.
        onclose?: () => void;
        // A field, between the text and the buttons.
        children?: Snippet;
        actions?: Snippet;
    }
    let {
        title,
        text = "",
        role = "dialog",
        onclose,
        children,
        actions,
        class: extra,
        ...rest
    }: Props = $props();

    const id = $props.id();
    const dialog = $derived(role !== "none");
    let card: HTMLDivElement;

    onMount(() => {
        if (!untrack(() => onclose)) return;
        const first =
            card.querySelector<HTMLElement>("[autofocus]") ??
            card.querySelector<HTMLElement>(FocusTrap.FOCUSABLE) ??
            card;
        const modal = new Modal(card, first, () => onclose?.());
        return () => modal.destroy();
    });
</script>

<div
    {...rest}
    role={dialog ? role : undefined}
    tabindex="-1"
    aria-modal={dialog ? "true" : undefined}
    aria-labelledby={dialog ? `${id}-title` : undefined}
    aria-describedby={dialog && text ? `${id}-text` : undefined}
    class={["ask", extra]}
    bind:this={card}
>
    <div class="words">
        <h2 id="{id}-title">{title}</h2>
        {#if text}<p id="{id}-text">{text}</p>{/if}
    </div>
    {@render children?.()}
    <div class="actions">
        {#if actions}
            {@render actions()}
        {:else}
            <PillButton kind="quiet" label="Cancel" onclick={onclose} />
        {/if}
    </div>
</div>

<style>
    .ask {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-20);
        width: var(--width-ask);
        max-width: 100%;
        padding: var(--size-26);
        border-radius: var(--radius-ask);
        background: var(--color-surface);
        box-shadow: var(--shadow-ask);
    }

    .words {
        display: flex;
        flex-direction: column;
        gap: var(--size-7);
    }

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
        line-height: var(--size-26);
        letter-spacing: var(--tracking-section);
        overflow-wrap: anywhere;
    }

    p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--size-10);
    }

    @container folium (max-width: 559.98px) {
        .ask {
            width: 100%;
            border-radius: var(--radius-sheet-look) var(--radius-sheet-look) 0 0;
            padding-bottom: max(var(--size-30), env(safe-area-inset-bottom, 0px));
        }
    }
</style>
