<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLInputAttributes } from "svelte/elements";
    import Glyph from "./Glyph.svelte";

    interface Props extends Omit<HTMLInputAttributes, "value" | "size"> {
        value?: string;
        // The hint that shows while nothing is typed.
        placeholder?: string;
        // The name for a screen reader, when the hint is not enough.
        label?: string;
        icon?: Snippet;
        // At the right end, such as a button that empties the field.
        end?: Snippet;
        // What is typed. A phone must not treat the last three as prose: it would add a space
        // after a "." and change the first letter.
        kind?: "text" | "email" | "address" | "code";
    }
    let {
        value = $bindable(""),
        placeholder = "Search notes and artifacts",
        label,
        icon,
        end,
        kind = "text",
        class: extra,
        ...rest
    }: Props = $props();

    // Not the type "url" for an address: its form check refuses git@host:folder/repo.git.
    const typing = $derived(
        kind === "text"
            ? {}
            : {
                  type: kind === "email" ? ("email" as const) : ("text" as const),
                  inputmode:
                      kind === "email"
                          ? ("email" as const)
                          : kind === "address"
                            ? ("url" as const)
                            : undefined,
                  autocapitalize: "none" as const,
                  spellcheck: false,
              },
    );

    // Set as an attribute: where the browser has a property of this name, "off" would turn
    // it on.
    function asTyped(input: HTMLInputElement): void {
        if (kind !== "text") input.setAttribute("autocorrect", "off");
    }
</script>

<label class={["field", extra]}>
    <span class="kind">
        {#if icon}{@render icon()}{:else}<Glyph name="search" color="currentColor" />{/if}
    </span>
    <input
        type="text"
        aria-label={label ?? placeholder}
        {placeholder}
        {...typing}
        {...rest}
        {@attach asTyped}
        bind:value
    />
    {@render end?.()}
</label>

<style>
    .field {
        --glyph-size: var(--size-17);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
        height: var(--size-38);
        padding: 0 var(--size-14);
        border-radius: var(--radius-round);
        background: var(--color-lift);
    }

    /* The ring goes around the whole field, not around the text in it. */
    .field:focus-within {
        outline: var(--focus-ring);
        outline-offset: var(--focus-space);
    }

    @media (hover: hover) {
        .field:hover:not(:has(input:disabled)) {
            background: var(--color-hair);
        }
    }

    .field:active:not(:has(input:disabled)) {
        background: var(--color-press);
    }

    .field:has(input:disabled) {
        opacity: var(--opacity-disabled);
    }

    /* A field with no icon has no room for one. */
    .kind:empty {
        display: none;
    }

    .kind {
        display: flex;
        flex: none;
        color: var(--color-quiet);
    }

    input {
        flex: 1;
        min-width: 0;
        height: 100%;
        color: var(--color-ink);
        caret-color: var(--color-accent);
        font-size: var(--type-13);
        line-height: var(--leading-22);
    }

    .field input:focus-visible {
        outline: 0;
    }

    input::placeholder {
        color: var(--color-quiet);
        opacity: 1;
    }

    @media (pointer: coarse) {
        .field {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .field {
            --glyph-size: var(--size-21);
            gap: var(--size-13);
            height: var(--size-52);
            padding-left: var(--size-18);
        }

        input {
            font-size: var(--type-16);
        }
    }
</style>
