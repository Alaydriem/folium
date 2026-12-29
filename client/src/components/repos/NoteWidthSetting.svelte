<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { NoteWidth } from "../look/frames/NoteWidth";
    import type { NoteWidthValue } from "../look/frames/NoteWidthValue";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import Slider from "../look/parts/Slider.svelte";

    const id = $props.id();
    const { value: width } = NoteWidth;
    const choices: { choice: NoteWidthValue["choice"]; label: string }[] = [
        { choice: "fill", label: "Fill the window" },
        { choice: "fixed", label: "Fixed" },
    ];

    function keep(next: NoteWidthValue): void {
        void NoteWidth.keep(next).catch(() => warn("the note width was not saved"));
    }
</script>

<div class="note-width">
    <SettingLine {id} title="Note width" text="For all notes on this computer.">
        {#snippet end()}
            <div class="control">
                <div class="choices" role="radiogroup" aria-labelledby="{id}-title">
                    {#each choices as { choice, label } (choice)}
                        <label>
                            <input
                                type="radio"
                                name="{id}-choice"
                                checked={$width.choice === choice}
                                onchange={() => keep({ ...$width, choice })}
                            />
                            {label}
                        </label>
                    {/each}
                </div>
                <Slider
                    label="Width of a note"
                    value={$width.px}
                    min={NoteWidth.LEAST}
                    max={NoteWidth.MOST}
                    step={NoteWidth.STEP}
                    text="{$width.px} px"
                    disabled={$width.choice === "fill"}
                    oninput={(px) => NoteWidth.show({ ...$width, px })}
                    onchange={(px) => keep({ ...$width, px })}
                />
            </div>
        {/snippet}
    </SettingLine>
</div>

<style>
    .control {
        display: flex;
        flex-direction: column;
        gap: var(--size-12);
        width: var(--width-setting);
        max-width: 100%;
    }

    .choices {
        display: flex;
        gap: var(--size-2);
        padding: var(--size-3);
        border-radius: var(--radius-round);
        background: var(--color-base);
    }

    label {
        display: flex;
        position: relative;
        flex: 1;
        justify-content: center;
        padding: var(--size-7) var(--size-12);
        border-radius: var(--radius-round);
        color: var(--color-soft);
        font-size: var(--type-14);
        cursor: pointer;
    }

    label:has(input:checked) {
        background: var(--color-accent-wash);
        color: var(--color-accent);
    }

    /* The whole choice takes the press and shows the focus. */
    input {
        position: absolute;
        inset: 0;
        appearance: none;
        border-radius: var(--radius-round);
        cursor: pointer;
    }

    @media (pointer: coarse) {
        label {
            align-items: center;
            min-height: var(--size-touch);
        }
    }

    /* A note on a phone always fills its screen. */
    @container folium (max-width: 559.98px) {
        .note-width {
            display: none;
        }
    }
</style>
