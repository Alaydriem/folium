<script lang="ts">
    import { onMount, untrack } from "svelte";
    import { Modal } from "../../js/app/overlay/Modal";
    import { Prompt } from "../../js/app/overlay/Prompt";
    import type { QuestionState } from "../../js/app/overlay/QuestionState";
    import AskCard from "../look/groups/AskCard.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";

    interface Props {
        question: QuestionState;
    }
    let { question }: Props = $props();

    let form: HTMLFormElement;
    let value = $state(untrack(() => question.value));
    // A text selection dragged out of the field ends in a click on the scrim.
    let pressedOutside = false;

    const empty = $derived(question.kind === "prompt" && value.trim() === "");

    function no(): void {
        question.answer(false, "");
    }

    function submit(event: SubmitEvent): void {
        event.preventDefault();
        if (!empty) question.answer(true, value);
    }

    // A dangerous question starts on the button that answers no.
    onMount(() => {
        const input = form.querySelector("input");
        const first =
            input ??
            form.querySelector<HTMLElement>(question.danger ? "[data-no]" : '[type="submit"]');
        const modal = new Modal(form, first, no);
        input?.setSelectionRange(0, Prompt.stem(input.value));
        return () => modal.destroy();
    });
</script>

<div
    class={["scrim", { sheet: question.sheet }]}
    role="presentation"
    data-scrim
    onpointerdown={(e) => (pressedOutside = e.target === e.currentTarget)}
    onclick={(e) => {
        if (pressedOutside && e.target === e.currentTarget) no();
    }}
>
    <form bind:this={form} onsubmit={submit}>
        <AskCard
            title={question.title}
            text={question.body}
            role={question.kind === "confirm" ? "alertdialog" : "dialog"}
        >
            {#if question.kind === "prompt"}
                {#snippet none()}{/snippet}
                <InputField bind:value icon={none} label={question.title} placeholder="" />
            {/if}
            {#snippet actions()}
                <PillButton kind="quiet" label={question.cancel} data-no onclick={no} />
                <PillButton
                    kind={question.danger ? "danger" : "main"}
                    label={question.action}
                    type="submit"
                    disabled={empty}
                />
            {/snippet}
        </AskCard>
    </form>
</div>

<style>
    .scrim {
        position: absolute;
        inset: 0;
        z-index: var(--layer-dialog);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--size-12);
        background: var(--color-scrim-look);
    }

    .scrim.sheet {
        align-items: flex-end;
        padding: 0;
    }

    form {
        display: flex;
        justify-content: center;
        max-width: 100%;
        max-height: 100%;
        overflow-y: auto;
        animation: appear var(--motion-fast) var(--motion-ease);
    }

    .sheet form {
        width: 100%;
    }

    @keyframes appear {
        from {
            opacity: 0;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        form {
            animation: none;
        }
    }
</style>
