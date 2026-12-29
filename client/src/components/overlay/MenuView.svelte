<script lang="ts">
    import { onMount, untrack } from "svelte";
    import { Menu, type MenuItem } from "../../js/app/overlay/Menu";
    import type { MenuState } from "../../js/app/overlay/MenuState";
    import type { OverlayStore } from "../../js/app/overlay/OverlayStore";
    import { Sheet } from "../../js/app/overlay/Sheet";
    import PopMenu from "../look/groups/PopMenu.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import Row from "../look/rows/MenuItem.svelte";
    import { MenuGlyph } from "./MenuGlyph";
    import MenuList from "./MenuList.svelte";

    interface Props {
        menu: MenuState;
        store: OverlayStore;
    }
    let { menu, store }: Props = $props();

    let root: HTMLDivElement;
    let panel = $state<HTMLDivElement>();
    let keys: Menu | null = null;
    let shown: MenuItem[] = [];

    // A popover keeps each open list beside its parent. A sheet shows only the deepest one.
    const lists = $derived([
        { entries: menu.entries, label: menu.title },
        ...menu.trail.map((item) => ({
            entries: Menu.arrange(item.submenu ?? []),
            label: item.label,
        })),
    ]);
    const last = $derived(lists[lists.length - 1]);
    // A tree can be wider than other menus, so that the names of deep folders fit.
    const tree = $derived(
        menu.entries.some((entry) => Menu.isItem(entry) && entry.depth !== undefined),
    );

    function choose(item: MenuItem, depth: number): void {
        if (item.submenu) {
            store.leave(depth);
            store.enter(item);
            return;
        }
        store.closeMenu();
        item.pick?.(item);
    }

    function back(): boolean {
        if (menu.trail.length === 0) return false;
        store.leave(menu.trail.length - 1);
        return true;
    }

    // The line on which the pointer went down. Lines can move before it goes up, and a tap
    // then lands on another one.
    let pressed: string | null = null;

    function lineKey(target: EventTarget | null): string | null {
        return (target as Element | null)?.closest("[data-key]")?.getAttribute("data-key") ?? null;
    }

    function press(event: PointerEvent): void {
        pressed = lineKey(event.target) ?? "";
    }

    // Runs before the row. A click from a key has no detail, and no press.
    function release(event: MouseEvent): void {
        const key = lineKey(event.target);
        if (event.detail > 0 && pressed !== null && key !== null && key !== pressed) {
            event.stopPropagation();
        }
        pressed = null;
    }

    // The browser menu has no use on top of this one.
    function refuse(event: Event): void {
        event.preventDefault();
    }

    function place(): void {
        const bounds = { width: store.host.clientWidth, height: store.host.clientHeight };
        const origin = store.host.getBoundingClientRect();
        const levels = [...root.querySelectorAll<HTMLElement>("[data-menu-level]")];
        levels.forEach((level, depth) => {
            const size = { width: level.offsetWidth, height: level.offsetHeight };
            let at;
            if (depth === 0 && menu.under) {
                const under = Menu.below(menu.under, size.width, bounds);
                level.style.maxHeight = `${under.height}px`;
                at = under;
            } else if (depth === 0) {
                at = Menu.place(menu.point, size, bounds);
            } else {
                const parent = levels[depth - 1];
                const row = parent.querySelector('[aria-expanded="true"]') ?? parent;
                const rect = row.getBoundingClientRect();
                const side = parent.getBoundingClientRect();
                at = Menu.beside(
                    {
                        left: side.left - origin.left,
                        right: side.right - origin.left,
                        top: rect.top - origin.top,
                    },
                    size,
                    bounds,
                );
            }
            level.style.left = `${at.left}px`;
            level.style.top = `${at.top}px`;
        });
    }

    // Focus follows the lists: into a new one, or back to the row that opened the closed one.
    function focus(trail: MenuItem[]): void {
        if (trail.length < shown.length) {
            const label = shown[trail.length].label;
            const items = [...root.querySelectorAll<HTMLElement>(Menu.ITEMS)];
            items.find((item) => item.getAttribute("aria-label") === label)?.focus();
        } else {
            keys?.focusFirst();
        }
        shown = trail;
    }

    onMount(() => {
        keys = new Menu(root, { close: () => store.closeMenu(), back }, !menu.sheet);
        const sheet = panel ? new Sheet(panel, () => store.closeMenu()) : null;
        return () => {
            keys?.destroy();
            sheet?.destroy();
        };
    });

    // The line with the focus, kept while the lines of the open list change.
    let held: string | null = null;
    $effect.pre(() => {
        void menu;
        const at = document.activeElement;
        held = root?.contains(at) ? lineKey(at) : null;
    });

    // A row that moves loses the focus, so its line takes it again.
    function stay(): void {
        const items = [...root.querySelectorAll<HTMLElement>(Menu.ITEMS)];
        const line = items.find((item) => lineKey(item) === held);
        if (line) line.focus({ preventScroll: true });
        else keys?.focusFirst();
    }

    $effect(() => {
        const trail = menu.trail;
        untrack(() => {
            if (!menu.sheet) place();
            if (trail !== shown) focus(trail);
            else if (held !== null) stay();
        });
    });
</script>

{#if menu.sheet}
    <div
        class="scrim"
        role="presentation"
        data-scrim
        onclick={() => store.closeMenu()}
        oncontextmenu={refuse}
    ></div>
{/if}
<div
    class={menu.sheet ? "bottom" : "float"}
    role="presentation"
    bind:this={root}
    oncontextmenu={refuse}
    onpointerdowncapture={press}
    onclickcapture={release}
>
    {#if menu.sheet}
        <div
            class="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={menu.title}
            tabindex="-1"
            bind:this={panel}
        >
            <div class="strip" aria-hidden="true"><div class="handle"></div></div>
            <div class="top">
                <div class="about">
                    {#if menu.kind}
                        <span class="kind">
                            <Glyph name={MenuGlyph.of(menu.kind)} color="currentColor" />
                        </span>
                    {/if}
                    <div class="names">
                        <span class="title">{menu.title}</span>
                        {#if menu.detail}<span class="detail">{menu.detail}</span>{/if}
                    </div>
                </div>
            </div>
            <div role="menu" aria-label={last.label} data-menu-level>
                {#if menu.trail.length > 0}
                    {#snippet arrow()}<Glyph name="back" color="currentColor" />{/snippet}
                    <Row
                        label={last.label}
                        icon={arrow}
                        aria-label="Back from {last.label}"
                        onclick={back}
                    />
                {/if}
                <MenuList
                    entries={last.entries}
                    choose={(item) => choose(item, menu.trail.length)}
                />
            </div>
        </div>
    {:else}
        {#each lists as list, depth (depth)}
            <PopMenu class={["popover", { tree }]} label={list.label}>
                <MenuList
                    entries={list.entries}
                    open={menu.trail[depth]}
                    choose={(item) => choose(item, depth)}
                />
            </PopMenu>
        {/each}
    {/if}
</div>

<style>
    .float {
        display: contents;
    }

    .float :global(.popover) {
        position: absolute;
        max-height: calc(100% - 2 * var(--size-12));
        pointer-events: auto;
        animation: appear var(--motion-fast) var(--motion-ease);
    }

    .float :global(.popover.tree) {
        width: max-content;
        min-width: var(--width-pop);
        max-width: min(var(--width-pop-tree), 100% - 2 * var(--size-12));
    }

    .sheet :global([role^="menuitem"]:focus-visible) {
        background: var(--color-hair);
    }

    .scrim {
        position: absolute;
        inset: 0;
        background: var(--color-scrim-look);
    }

    /* The top of the page lies under the status bar of a phone, which takes a drag that starts
       there. So the longest sheet leaves room above its bar. */
    .bottom {
        position: absolute;
        right: 0;
        bottom: 0;
        left: 0;
        display: flex;
        flex-direction: column;
        max-height: calc(100% - var(--size-44));
    }

    .sheet {
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: var(--size-10) var(--size-12) max(var(--size-30), var(--inset-bottom));
        border-radius: var(--radius-sheet-look) var(--radius-sheet-look) 0 0;
        background: var(--color-lift);
        box-shadow: var(--shadow-sheet-look);
        animation: rise var(--motion-panel) var(--motion-ease);
    }

    .top {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding-bottom: var(--size-8);
        touch-action: none;
    }

    /* It stays at the top of a sheet that scrolls. What is under it still takes a tap. */
    .strip {
        position: sticky;
        z-index: var(--layer-handle);
        top: calc(-1 * var(--size-10));
        display: flex;
        justify-content: center;
        align-items: flex-start;
        height: var(--size-44);
        margin-top: calc(-1 * var(--size-10));
        margin-bottom: calc(var(--size-10) + var(--size-4) + var(--size-12) - var(--size-44));
        padding-top: var(--size-10);
        pointer-events: none;
    }

    /* The content scrolls away behind the handle, not through it. */
    .strip::before {
        position: absolute;
        inset: 0 0 auto;
        height: calc(var(--size-10) + var(--size-4) + var(--size-4));
        background: var(--color-lift);
        content: "";
        /* A row that it hides must not take a tap. */
        pointer-events: auto;
    }

    .handle {
        position: relative;
        width: var(--size-40);
        height: var(--size-4);
        border-radius: var(--radius-line);
        background: var(--color-quiet);
    }

    .about {
        --glyph-size: var(--size-22);
        display: flex;
        align-items: center;
        gap: var(--size-12);
        width: 100%;
        padding: 0 var(--size-12);
    }

    .kind {
        display: flex;
        color: var(--color-soft);
    }

    .names {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
        overflow-wrap: anywhere;
    }

    .title {
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
        line-height: var(--leading-29);
    }

    .detail {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    @keyframes appear {
        from {
            opacity: 0;
        }
    }

    @keyframes rise {
        from {
            transform: translateY(100%);
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .float :global(.popover),
        .sheet {
            animation: none;
        }
    }
</style>
