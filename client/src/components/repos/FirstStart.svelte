<script lang="ts">
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import Cover from "../look/parts/Cover.svelte";
    import PillButton from "../look/parts/PillButton.svelte";

    interface Props {
        // False where no folder can be picked, such as on a phone.
        picker: boolean;
        failure?: string;
        onopen: () => void;
        onnew: () => void;
        onclone: (address: string) => void;
    }
    let { picker, failure = "", onopen, onnew, onclone }: Props = $props();

    let address = $state("");
</script>

<div class="first-start">
    <div class="sky"><Cover /></div>
    <div class="page">
        <div class="words">
            <h1>Where are your notes?</h1>
            <p>A repo is one folder of notes and artifacts, kept with git.</p>
            {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
        </div>
        <div class="ways">
            {#if picker}
                <section>
                    <span class="mark"><Glyph name="folder" color="var(--color-accent)" /></span>
                    <h2>Open a folder</h2>
                    <p>A git repo that is on this device.</p>
                    <div class="act">
                        <PillButton label="Choose folder" onclick={onopen} />
                    </div>
                </section>
            {/if}
            <section class="clone">
                <span class="mark"><Glyph name="repo" color="var(--color-water)" /></span>
                <h2>Clone a repo</h2>
                <p>Copy a repo from its address.</p>
                <form
                    class="act"
                    onsubmit={(event) => {
                        event.preventDefault();
                        onclone(address.trim());
                    }}
                >
                    <span class="address">
                        <InputField label="Address" placeholder="https://" bind:value={address}>
                            {#snippet icon()}<Glyph name="link" />{/snippet}
                        </InputField>
                    </span>
                    <PillButton type="submit" kind={picker ? "quiet" : "main"} label="Clone" />
                </form>
            </section>
            <section>
                <span class="mark"><Glyph name="plus" color="var(--color-leaf)" /></span>
                <h2>Start a new repo</h2>
                <p>Only on this device, with no remote.</p>
                <div class="act">
                    <PillButton kind="quiet" label="New repo" onclick={onnew} />
                </div>
            </section>
        </div>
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

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-16);
        font-weight: 700;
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

    section {
        --glyph-size: var(--size-22);
        display: flex;
        flex: 1 1 var(--size-200);
        flex-direction: column;
        align-items: flex-start;
        gap: var(--size-8);
        padding: var(--size-24);
        border-radius: var(--radius-card);
        background: var(--color-base);
    }

    .clone {
        flex: 1.6 1 var(--size-300);
    }

    .act {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
        margin-top: auto;
        padding-top: var(--size-16);
    }

    .address {
        flex: 1;
        min-width: 0;
    }
</style>
