<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { NoteDrop } from "../../../js/app/editor/NoteDrop";

    interface Props {
        title: string;
        // Renames the note, and says if it has that name now. Without it the title is only text.
        // `entered` is false when the person left the title instead of pressing Enter.
        onrename?: (name: string, entered: boolean) => Promise<boolean>;
        // Enter was pressed and the title is settled.
        ondone?: () => void;
    }
    let { title, onrename, ondone }: Props = $props();

    const hint = $props.id();
    // Only for the first look. After it the effect below sets the text, so that a new title does
    // not take away what the person types.
    const first = untrack(() => title);
    let field = $state<HTMLElement>();
    let typed = false;
    let running = false;
    let destroyed = false;

    $effect(() => {
        const text = title;
        if (field && !typed) field.textContent = text;
    });

    // An input method can put in a hard space or a line end.
    function name(): string {
        return (field?.textContent ?? "").replace(/[\r\n\u00a0]+/g, " ").trim();
    }

    function restore(): void {
        typed = false;
        if (field) field.textContent = title;
    }

    async function commit(entered: boolean): Promise<void> {
        if (running || destroyed || !onrename) return;
        const wanted = name();
        if (!typed || !wanted || wanted === title) {
            restore();
            if (entered) ondone?.();
            return;
        }
        running = true;
        const done = await onrename(wanted, entered).catch(() => false);
        running = false;
        if (destroyed) return;
        if (done) {
            restore();
            if (entered) ondone?.();
            return;
        }
        // A question can take the focus and give it to nobody.
        const { activeElement } = document;
        const away = activeElement && activeElement !== document.body && activeElement !== field;
        if (entered && !away) field?.focus();
        else restore();
    }

    function keydown(event: KeyboardEvent): void {
        if (event.isComposing) return;
        if (event.key === "Enter") {
            event.preventDefault();
            void commit(true);
        } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (!running) restore();
        }
    }

    // The Enter of some phone keyboards comes only as an edit.
    function beforeinput(event: InputEvent): void {
        if (event.inputType !== "insertParagraph" && event.inputType !== "insertLineBreak") return;
        event.preventDefault();
        void commit(true);
    }

    function paste(event: ClipboardEvent): void {
        event.preventDefault();
        const text = event.clipboardData?.getData("text/plain") ?? "";
        const line = text.trim().replace(/\s*[\r\n]+\s*/g, " ");
        // The only way to put text in that the undo of the field knows.
        if (line) document.execCommand("insertText", false, line);
    }

    // Words that are dragged here would leave the note and become the name of the file. The page
    // takes the files.
    function dragover(event: DragEvent): void {
        if (NoteDrop.concerns(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    }

    // The focus comes back with the window, so the text waits.
    function blur(): void {
        if (document.hasFocus()) void commit(false);
    }

    // A tab can close with its keys, and then nothing tells that the title was left.
    onDestroy(() => {
        const wanted = name();
        destroyed = true;
        if (typed && !running && wanted && wanted !== title) void onrename?.(wanted, false);
    });
</script>

{#if onrename}
    <h1
        class="field"
        bind:this={field}
        contenteditable="plaintext-only"
        spellcheck="false"
        enterkeyhint="done"
        aria-describedby={hint}
        oninput={() => (typed = true)}
        onkeydown={keydown}
        onbeforeinput={beforeinput}
        onpaste={paste}
        onblur={blur}
        ondragover={dragover}
    >
        {first}
    </h1>
    <span id={hint} hidden>Press Enter to rename</span>
{:else}
    <h1>{title}</h1>
{/if}

<style>
    h1 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-38);
        font-weight: 700;
        line-height: var(--leading-44);
        letter-spacing: var(--tracking-title);
        overflow-wrap: anywhere;
    }

    .field {
        outline: none;
        cursor: text;
        white-space: pre-wrap;
    }

    .field:hover,
    .field:focus {
        box-shadow: 0 var(--size-1) 0 var(--color-quiet);
    }

    @container folium (max-width: 559.98px) {
        h1 {
            font-size: var(--type-32);
            line-height: var(--leading-38);
        }
    }
</style>
