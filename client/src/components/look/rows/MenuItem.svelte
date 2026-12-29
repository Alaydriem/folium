<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Glyph from "../parts/Glyph.svelte";

    interface Props extends HTMLButtonAttributes {
        label?: string;
        // The keys of the shortcut, such as Ctrl+Enter.
        keys?: string;
        state?: "plain" | "selected" | "danger";
        // Shows an arrow because the row opens another list.
        more?: boolean;
        icon?: Snippet;
        // The steps in of a row of a tree.
        depth?: number;
        // Shown at the right.
        count?: number;
        // The row of a tree that stands for what is open. The menu starts there.
        current?: boolean;
    }
    let {
        label = "Rename",
        keys = "",
        state = "plain",
        more = false,
        icon,
        depth = 0,
        count,
        current = false,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<button
    type="button"
    role="menuitem"
    aria-label={label}
    aria-keyshortcuts={keys ? keys.replace("Ctrl", "Control") : undefined}
    {...rest}
    class={["menu-item", state, current && "current", extra]}
    data-current={current || undefined}
>
    {#if depth > 0}
        <span class="steps" aria-hidden="true">
            {#each { length: depth }, step (step)}<span class="step"></span>{/each}
        </span>
    {/if}
    <span class="kind">
        {#if icon}{@render icon()}{:else}<Glyph name="pencil" color="currentColor" />{/if}
    </span>
    <span class="label">{label}</span>
    {#if keys}<span class="keys" aria-hidden="true">{keys}</span>{/if}
    {#if current}<span class="kind tick"><Glyph name="check" color="currentColor" /></span>{/if}
    {#if count !== undefined}<span class="count" aria-hidden="true">{count}</span>{/if}
    {#if more}<span class="kind"><Glyph name="right" color="currentColor" /></span>{/if}
</button>

<style>
    .menu-item {
        --glyph-size: var(--size-17);
        --gap: var(--size-11);
        --step: var(--size-22);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--gap);
        width: 100%;
        height: var(--size-34);
        padding: 0 var(--size-11);
        border-radius: var(--radius-menu);
        color: var(--color-ink);
    }

    /* The icon starts where the last step ends. */
    .steps {
        display: flex;
        flex: none;
        align-self: stretch;
        margin-right: calc(-1 * var(--gap));
    }

    /* The line of a step is under the icon of the folder that holds the row. */
    .step {
        position: relative;
        width: var(--step);
    }

    .step::before {
        position: absolute;
        top: 0;
        bottom: 0;
        left: var(--size-8);
        width: var(--line-width);
        background: var(--color-thread);
        content: "";
    }

    .kind {
        display: flex;
        flex: none;
        color: var(--color-soft);
    }

    .label {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .keys {
        flex: none;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        white-space: nowrap;
    }

    .count {
        flex: none;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        font-variant-numeric: tabular-nums;
    }

    .current {
        background: var(--color-hair);
    }

    .current,
    .current .kind {
        color: var(--color-accent);
    }

    .selected {
        background: var(--color-hair);
    }

    .selected .keys {
        color: var(--color-soft);
    }

    .menu-item[aria-disabled="true"] {
        opacity: var(--opacity-disabled);
        cursor: default;
    }

    .danger,
    .danger .kind {
        color: var(--color-clay);
    }

    @media (hover: hover) {
        .menu-item:hover:not(:disabled, [aria-disabled="true"]) {
            background: var(--color-hair);
        }

        .menu-item:hover:not(:disabled) .keys {
            color: var(--color-soft);
        }
    }

    .menu-item:active:not(:disabled) {
        background: var(--color-press);
    }

    @media (pointer: coarse) {
        .menu-item {
            height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .menu-item {
            --glyph-size: var(--size-21);
            --gap: var(--size-14);
            --step: var(--size-24);
            height: var(--size-52);
        }

        .label {
            font-size: var(--type-16);
            line-height: var(--leading-24);
        }

        .keys {
            display: none;
        }

        /* A deep folder keeps room for its name. */
        .step:nth-child(n + 5) {
            display: none;
        }
    }
</style>
