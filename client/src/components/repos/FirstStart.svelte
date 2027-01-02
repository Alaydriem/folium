<script lang="ts">
    import { readable } from "svelte/store";
    import { PhoneContext } from "../phone/PhoneContext";
    import Cover from "../look/parts/Cover.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import StartCard from "./StartCard.svelte";
    import UsageQuestion from "./UsageQuestion.svelte";

    interface Props {
        // False where no folder can be picked, such as on a phone.
        picker: boolean;
        failure?: string;
        onstart: () => void;
        onclone: () => void;
        onopen: () => void;
        // Goes back to the notebooks of a backup, when some wait.
        onback?: () => void;
    }
    let { picker, failure = "", onstart, onclone, onopen, onback }: Props = $props();

    const small = PhoneContext.find()?.small ?? readable(false);
</script>

<div class="first-start">
    <div class="sky"><Cover /></div>
    <div class="page">
        {#if onback}
            <div class="back">
                <PillButton kind="quiet" label="Back to your notebooks" onclick={onback} />
            </div>
        {/if}
        <div class="words">
            <h1>Start your notebook</h1>
            <p>
                A notebook for living ideas. It is one folder of notes and artifacts, and it is
                yours.
            </p>
            {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
        </div>
        <!-- Under the ways it is off a phone's first screen. Moved here, and not only drawn
             here, so that the Tab key finds it in the same order. -->
        {#if $small}<UsageQuestion />{/if}
        <div class="ways">
            <div class="start">
                <StartCard
                    glyph="plus"
                    color="var(--color-leaf)"
                    title="Start a notebook"
                    text="A new, empty one on this {picker ? 'PC' : 'device'}."
                    action="Start a notebook"
                    kind="main"
                    onclick={onstart}
                />
            </div>
            <div class="other">
                <StartCard
                    glyph="repo"
                    color="var(--color-water)"
                    title="Clone a notebook"
                    text="Copy one that you keep on a git server."
                    action={picker ? "Clone" : "Clone a notebook"}
                    onclick={onclone}
                />
            </div>
            {#if picker}
                <div class="other">
                    <StartCard
                        glyph="folder"
                        color="var(--color-accent)"
                        title="Open a folder"
                        text="Use notes that are already on this PC."
                        action="Choose folder"
                        onclick={onopen}
                    />
                </div>
            {/if}
        </div>
        {#if !$small}<UsageQuestion />{/if}
    </div>
</div>

<style>
    .first-start {
        position: relative;
        height: 100%;
        overflow: auto;
    }

    .sky {
        --cover-height: 100%;
        position: absolute;
        top: 0;
        right: 0;
        left: 0;
        height: 52%;
    }

    .page {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--size-30);
        padding: 22% var(--size-24) var(--size-32);
    }

    .back {
        align-self: flex-start;
    }

    .words {
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        text-align: center;
    }

    h1 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-38);
        font-weight: 700;
        line-height: var(--size-46);
    }

    p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }

    .failure {
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }

    .ways {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        align-items: stretch;
        gap: var(--size-16);
        width: 100%;
        max-width: calc(var(--width-page) + var(--size-200));
    }

    .start,
    .other {
        display: flex;
        flex: 1 1 var(--size-200);
        min-width: 0;
    }

    .start {
        flex: 1.4 1 var(--size-300);
    }

    @container folium (max-width: 559.98px) {
        .page {
            padding-inline: var(--inset-phone);
        }

        .words {
            align-self: stretch;
            text-align: left;
        }

        .ways {
            flex-direction: column;
            /* A column that wraps takes the width of its longest text. */
            flex-wrap: nowrap;
        }

        .start,
        .other {
            flex: none;
        }
    }
</style>
