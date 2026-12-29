<script lang="ts">
    import type { RepoSettings } from "../../js/bindings/RepoSettings";
    import { MenuGlyph } from "../overlay/MenuGlyph";
    import { IconChoices } from "../look/panels/IconChoices";
    import Glyph from "../look/parts/Glyph.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import { RepoDye } from "./RepoDye";

    interface Props {
        settings: Pick<RepoSettings, "color" | "dye" | "icon">;
        onchange: (next: Partial<RepoSettings>) => void;
    }
    let { settings, onchange }: Props = $props();

    // What a person reads for the name of each icon.
    const words: Record<string, string> = {
        folder: "Folder",
        plant: "Plant",
        water: "Drop",
        sun: "Sun",
        tool: "Tool",
        book: "Book",
        star: "Star",
        people: "People",
        place: "Map",
        language: "Languages",
        palette: "Paint",
        repo: "Branches",
        graph: "Graph",
        clock: "Clock",
        calendar: "Calendar",
        inbox: "Inbox",
        note: "Page",
        image: "Picture",
    };

    const id = $props.id();
    const icon = $derived(RepoDye.icon(settings));
    const chosen = $derived(RepoDye.name(settings));
    const color = $derived(RepoDye.of(settings));
</script>

<div class="dye-picker">
    <div class="icons" role="group" aria-label="Icon">
        {#each IconChoices.icons as name (name)}
            <button
                type="button"
                class="icon"
                aria-pressed={name === icon}
                aria-label={words[name]}
                title={words[name]}
                onclick={() => onchange({ icon: name })}
            >
                <Glyph {name} color={name === icon ? color : "var(--color-soft)"} />
            </button>
        {/each}
    </div>
    <SectionLabel text="Color" />
    <div class="colors" role="radiogroup" aria-label="Color">
        {#each RepoDye.ALL as dye (dye)}
            {const tone = $derived(RepoDye.of({ color: settings.color, dye }))}
            <label class={{ chosen: dye === chosen }}>
                <span class="swatch" style:--dye={tone}>
                    <input
                        type="radio"
                        name="{id}-dye"
                        aria-label={dye}
                        checked={dye === chosen}
                        onchange={() => onchange({ dye })}
                    />
                    <Glyph name={MenuGlyph.of(icon)} color={tone} />
                </span>
                <span aria-hidden="true">{dye}</span>
            </label>
        {/each}
    </div>
</div>

<style>
    .dye-picker {
        --glyph-size: var(--size-20);
        display: flex;
        flex-direction: column;
        gap: var(--size-12);
        width: 100%;
        padding: var(--size-14) var(--size-20);
    }

    .icons,
    .colors {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(var(--size-44), 1fr));
        gap: var(--size-6);
        justify-items: center;
    }

    .colors {
        grid-template-columns: repeat(6, minmax(0, 1fr));
    }

    .icon {
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--size-40);
        height: var(--size-40);
        border-radius: var(--radius-round);
    }

    .icon[aria-pressed="true"] {
        background: var(--color-hair);
    }

    @media (hover: hover) {
        .icon:hover {
            background: var(--color-hair);
        }
    }

    label {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--size-4);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        cursor: pointer;
    }

    .chosen {
        color: var(--color-ink);
        font-weight: 700;
    }

    .swatch {
        display: flex;
        position: relative;
        align-items: center;
        justify-content: center;
        width: var(--size-40);
        height: var(--size-40);
        border-radius: var(--radius-card);
        background: color-mix(in srgb, var(--dye) 22%, transparent);
    }

    .chosen .swatch {
        box-shadow: 0 0 0 var(--size-2) var(--dye);
    }

    /* The whole swatch takes the press and shows the focus. */
    input {
        position: absolute;
        inset: 0;
        appearance: none;
        width: 100%;
        height: 100%;
        margin: 0;
        border-radius: var(--radius-card);
        cursor: pointer;
    }

    input:focus-visible {
        outline: var(--focus-ring);
        outline-offset: var(--size-4);
    }

    @container folium (max-width: 559.98px) {
        .colors {
            grid-template-columns: repeat(4, minmax(0, 1fr));
        }
    }

    @media (pointer: coarse) {
        .icons {
            grid-template-columns: repeat(auto-fill, minmax(var(--size-touch), 1fr));
        }

        .icon,
        .swatch {
            width: var(--size-touch);
            height: var(--size-touch);
        }
    }
</style>
