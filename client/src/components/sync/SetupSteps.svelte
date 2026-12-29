<script lang="ts">
    import type { SetupPhase } from "../../js/bindings/SetupPhase";
    import Glyph from "../look/parts/Glyph.svelte";
    import ProgressBar from "../look/parts/ProgressBar.svelte";
    import { SetupText } from "./SetupText";

    interface Props {
        phase: SetupPhase;
        done: number;
        total: number;
        // An address that uses a key has no token to accept.
        keyed: boolean;
    }
    let { phase, done, total, keyed }: Props = $props();

    const SENDING = "Sending your notebook";

    const steps = $derived(["Server found", ...(keyed ? [] : ["Token accepted"]), SENDING]);
    // The server took the token when the phase is past the first one.
    const at = $derived(phase === "Reaching" ? 0 : steps.length - 1);
    const percent = $derived(`${SetupText.percent(done, total)}%`);
</script>

<ol>
    {#each steps as step, index (step)}
        <li
            class={{ done: index < at, now: index === at }}
            aria-current={index === at ? "step" : undefined}
        >
            <span class="sign" aria-hidden="true">
                {#if index < at}
                    <Glyph name="check" color="var(--color-leaf)" />
                {:else}
                    <span class="dot"></span>
                {/if}
            </span>
            <div class="text">
                <span>{step}</span>
                {#if step === SENDING && index === at}
                    <ProgressBar
                        label={SENDING}
                        {done}
                        {total}
                        text={total ? percent : undefined}
                    />
                    {#if total}<span class="numbers">{percent}</span>{/if}
                {/if}
            </div>
        </li>
    {/each}
</ol>

<style>
    ol {
        display: flex;
        flex-direction: column;
        gap: var(--size-14);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        display: flex;
        gap: var(--size-13);
        color: var(--color-quiet);
    }

    .done {
        color: var(--color-soft);
    }

    .now {
        color: var(--color-ink);
        font-weight: 700;
    }

    .sign {
        --glyph-size: var(--size-18);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-18);
        height: var(--leading-22);
    }

    .dot {
        width: var(--size-5);
        height: var(--size-5);
        border-radius: var(--radius-round);
        background: var(--color-quiet);
    }

    .now .dot {
        width: var(--size-10);
        height: var(--size-10);
        background: var(--color-accent);
    }

    .text {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-8);
        min-width: 0;
        line-height: var(--leading-22);
    }

    .numbers {
        color: var(--color-soft);
        font-size: var(--type-13);
        font-weight: 400;
    }
</style>
