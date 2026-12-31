<script lang="ts">
    import type { EditorState } from "@codemirror/state";
    import type { EditorView } from "@codemirror/view";
    import type { ChosenCell } from "../../../js/app/editor/ChosenCell";
    import type { EditorMenu } from "../../../js/app/editor/EditorMenu";
    import { FormatTools } from "../../../js/app/editor/FormatTools";
    import { LineStyle } from "../../../js/app/editor/LineStyle";
    import { LinkFormat } from "../../../js/app/editor/LinkFormat";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";
    import { SearchSeeds } from "../../search/SearchSeeds";
    import FormatMenu from "./FormatMenu.svelte";

    interface Props {
        view: EditorView;
        // The state of the view that the tools show.
        state: EditorState;
        // The cell of a table that holds the words, in the place of the note.
        cell?: ChosenCell | null;
        menu: EditorMenu;
        // Opens the menus above the row.
        up?: boolean;
        mac?: boolean;
    }
    let { view, state: shown, cell = null, menu, up = false, mac = false }: Props = $props();

    let root: HTMLElement;
    let open = $state<"style" | "more" | null>(null);
    // A menu that a key opened holds the focus. One that a press opened leaves it in the text.
    let keyed = $state(false);

    const style = $derived(FormatTools.style(shown));
    const styled = $derived(LineStyle.can(shown));
    const tools = $derived(
        (cell ? FormatTools.cell(cell) : FormatTools.ALL).map((tool) => ({
            ...tool,
            off: !tool.can(shown),
            pressed: tool.active?.(shown),
        })),
    );

    $effect(() => {
        void shown;
        open = null;
    });

    function turn(which: "style" | "more", event: MouseEvent): void {
        keyed = event.detail === 0;
        open = open === which ? null : which;
    }

    function close(): void {
        const which = open;
        open = null;
        if (keyed) root.querySelector<HTMLElement>(`[data-opens="${which}"]`)?.focus();
    }

    function pick(run: () => void): void {
        close();
        run();
    }

    // What opens now gives the focus back to where it was, and the bar is gone by then.
    function ask(run: () => void): void {
        if (keyed) view.focus();
        run();
    }

    function key(event: KeyboardEvent): void {
        if (open && keyed) return;
        const buttons = [...root.querySelectorAll<HTMLElement>(".row button")];
        const at = buttons.indexOf(document.activeElement as HTMLElement);
        if (at < 0) return;
        const last = buttons.length - 1;
        const next = {
            ArrowRight: at === last ? 0 : at + 1,
            ArrowLeft: at === 0 ? last : at - 1,
            Home: 0,
            End: last,
        }[event.key];
        if (next !== undefined) buttons[next].focus();
        else if (event.key === "Escape") (cell?.field ?? view).focus();
        else return;
        event.preventDefault();
        event.stopPropagation();
    }

    // A menu that does not hold the focus gets no keys, so the window closes it.
    function outside(event: Event): void {
        if (!open || keyed) return;
        if (event instanceof KeyboardEvent) {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
        } else if (root.contains(event.target as Node)) {
            return;
        }
        open = null;
    }
</script>

<svelte:window onkeydowncapture={outside} onpointerdowncapture={outside} />

<!-- A press keeps the focus and the selection in the text. -->
<div
    class="format-tools"
    role="toolbar"
    tabindex="-1"
    aria-label="Format"
    bind:this={root}
    onpointerdown={(event) => event.preventDefault()}
    onmousedown={(event) => event.preventDefault()}
    onkeydown={key}
>
    <div class="row">
        {#if !cell}<button
                type="button"
                class="kind"
                data-opens="style"
                aria-label="Text style: {style}"
                title="Text style"
                aria-haspopup="menu"
                aria-expanded={open === "style"}
                aria-disabled={!styled || undefined}
                onclick={(event) => styled && turn("style", event)}
            >
                <span>{style}</span>
                <Glyph name="down" color="var(--color-quiet)" />
            </button>{/if}
        {#each tools as tool (tool.label)}
            <RoundButton
                tabindex={-1}
                aria-label={tool.label}
                title="{tool.label} ({mac ? 'Cmd' : 'Ctrl'}+{tool.key})"
                aria-pressed={tool.pressed}
                aria-disabled={tool.off || undefined}
                onclick={() => {
                    if (!tool.off) tool.run(view);
                }}
            >
                {#snippet icon()}<Glyph name={tool.glyph} color="currentColor" />{/snippet}
            </RoundButton>
        {/each}
        {#if !cell}<RoundButton
                tabindex={-1}
                data-opens="more"
                aria-label="More"
                title="More"
                aria-haspopup="menu"
                aria-expanded={open === "more"}
                onclick={(event) => turn("more", event)}
            >
                {#snippet icon()}<Glyph name="more" color="currentColor" />{/snippet}
            </RoundButton>{/if}
    </div>
    {#if open}
        <div class={["menu", open, { up }]}>
            {#if open === "style"}
                <FormatMenu
                    label="Text style"
                    items={FormatTools.STYLES.map(({ kind, label, glyph }) => ({
                        label,
                        glyph,
                        chosen: label === style,
                        run: () => pick(() => LineStyle.set(view, kind)),
                    }))}
                    onclose={keyed ? close : undefined}
                />
            {:else}
                <FormatMenu
                    label="More"
                    items={[
                        ...(menu.movable
                            ? [
                                  {
                                      label: "Move to a new note",
                                      glyph: "note" as const,
                                      run: () => pick(() => ask(() => void menu.moveOut(view))),
                                  },
                              ]
                            : []),
                        {
                            label: "Search for this",
                            glyph: "search",
                            disabled: !SearchSeeds.phrase(
                                shown.sliceDoc(shown.selection.main.from, shown.selection.main.to),
                            ),
                            run: () => pick(() => ask(() => menu.searchFor(view))),
                        },
                    ]}
                    onclose={keyed ? close : undefined}
                />
            {/if}
        </div>
    {/if}
</div>

<style>
    .format-tools {
        position: relative;
        display: flex;
        min-width: 0;
        max-width: 100%;
    }

    .row {
        display: flex;
        align-items: center;
        gap: var(--size-3);
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
    }

    .kind {
        --glyph-size: var(--size-14);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
        height: var(--round-size, var(--size-32));
        padding: 0 var(--size-11);
        border-radius: var(--radius-round);
        color: var(--color-ink);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: nowrap;
    }

    .kind:hover,
    .kind[aria-expanded="true"] {
        background: var(--color-hair);
    }

    .row :global([aria-pressed="true"]) {
        background: var(--color-hair);
        color: var(--color-accent);
    }

    .row :global([aria-disabled="true"]) {
        opacity: var(--opacity-disabled);
        cursor: default;
    }

    .menu {
        position: absolute;
        top: calc(100% + var(--size-8));
        left: 0;
        z-index: var(--layer-menu);
        max-width: 100%;
    }

    .menu.up {
        top: auto;
        bottom: calc(100% + var(--size-8));
    }

    .menu.more {
        right: 0;
        left: auto;
    }

    @media (pointer: coarse) {
        .kind {
            min-height: var(--size-touch);
        }
    }
</style>
