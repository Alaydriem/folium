<script lang="ts">
    import { onDestroy, onMount } from "svelte";
    import { get } from "svelte/store";
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import type { MenuEntry } from "../../js/app/overlay/Menu";
    import IdeaSheet from "../look/panels/IdeaSheet.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { RepoMark } from "../shell/RepoMark";
    import { ShellContext } from "../shell/ShellContext";
    import { PhoneContext } from "./PhoneContext";
    import { PhoneIdeaDraft } from "./PhoneIdeaDraft";

    interface Props {
        onclose: () => void;
    }
    let { onclose }: Props = $props();

    const services = ShellContext.use();
    const { api, overlays, flushes } = services;
    const { repos, current } = services.repos;
    const phone = PhoneContext.find();

    let chosen = $state(get(current) ?? "");
    const repo = $derived($repos.find((entry) => entry.id === chosen));
    let text = $state("");
    let unsaved = $state(false);
    // A file that exists stays in its repo.
    let fixed = $state(false);
    // One field, so that the first line can look like a title and stay part of the text.
    let area: HTMLDivElement;
    // Where the cursor was last, for a link or a picture that is chosen outside the field.
    let cursor: Range | null = null;
    let picture: HTMLInputElement;
    let made: PhoneIdeaDraft | null = null;

    function draft(): PhoneIdeaDraft {
        return (made ??= new PhoneIdeaDraft(api, chosen, (ok) => {
            unsaved = !ok;
            fixed = true;
        }));
    }

    function save(): void {
        // A failed save shows on the page, and the next letter tries again.
        void made?.flush().catch(() => {});
    }

    function changed(): void {
        if (chosen) draft().write(text);
    }

    function read(): void {
        // The field adds a line end of its own after the last one, to hold the cursor.
        text = area.innerText.replace(/\n$/, "");
        changed();
    }

    function keep(): void {
        const selection = window.getSelection();
        if (selection?.rangeCount && area.contains(selection.anchorNode)) {
            cursor = selection.getRangeAt(0).cloneRange();
        }
    }

    function insert(part: string): void {
        area.focus();
        const selection = window.getSelection();
        if (cursor) {
            selection?.removeAllRanges();
            selection?.addRange(cursor);
        }
        // Keeps the undo of the field, and tells it as typing does.
        document.execCommand("insertText", false, part);
    }

    function pickRepo(event: MouseEvent): void {
        if (fixed) return;
        const entries: MenuEntry[] = $repos.map((entry) => ({
            label: entry.name,
            icon: "repo",
            on: entry.id === chosen,
            pick: () => {
                if (entry.id === chosen) return;
                const first = chosen;
                void made?.discard().catch(async () => {
                    await warn("an idea was left in its first repo", { repo_id: first });
                });
                chosen = entry.id;
                made = null;
                fixed = false;
                unsaved = false;
                changed();
            },
        }));
        overlays.contextMenu.open(event, "Repos", entries);
    }

    async function link(event: MouseEvent): Promise<void> {
        const button = event.currentTarget as HTMLElement;
        const box = button.getBoundingClientRect();
        const choices = await api.linkChoices(chosen, "", made?.path ?? "");
        overlays.contextMenu.open(
            new MouseEvent("contextmenu", { clientX: box.left, clientY: box.top }),
            "Link to another note",
            choices.map((choice) => ({
                label: choice.title,
                icon: "note",
                pick: () => insert(choice.insert),
            })),
        );
    }

    // A picture lies beside its note, so the idea needs a file first.
    async function attach(): Promise<void> {
        const file = picture.files?.[0];
        picture.value = "";
        if (!file) return;
        try {
            if (!made?.path) {
                // The file starts with the name of the picture, which the link then replaces.
                draft().write(text.trim() ? text : file.name);
                await draft().flush();
            }
            const bytes = new Uint8Array(await file.arrayBuffer());
            const added = await api.addAttachment(chosen, made!.path!, file.name, bytes);
            insert(added.insert);
            save();
        } catch {
            overlays.toast.show("This file was not added.");
            await warn("an attachment was not saved", { repo_id: chosen });
        }
    }

    // Asked before the page goes. False keeps it, with its text.
    async function leave(): Promise<boolean> {
        try {
            await made?.close();
            return true;
        } catch {
            const anyway = await overlays.confirm.ask({
                title: "Close without saving?",
                body: "This idea was not saved.",
                action: "Close",
                cancel: "Keep it open",
                danger: true,
            });
            if (anyway) {
                made?.abandon();
                made = null;
            }
            return anyway;
        }
    }

    const unguard = phone?.guard(leave);

    const stop = flushes.register(
        () => ({ tabId: "idea", repoId: chosen, path: "" }),
        () => made?.flush() ?? Promise.resolve(),
    );

    onMount(() => {
        area.focus();
        const hidden = () => {
            if (document.visibilityState === "hidden") save();
        };
        window.addEventListener("blur", save);
        document.addEventListener("visibilitychange", hidden);
        return () => {
            window.removeEventListener("blur", save);
            document.removeEventListener("visibilitychange", hidden);
        };
    });

    // The back button takes the page away, so the last letters are saved here too.
    onDestroy(() => {
        stop();
        unguard?.();
        void made?.close().catch(() => {});
    });
</script>

<svelte:document onselectionchange={keep} />

{#snippet tools()}
    <div class="tools">
        <RoundButton aria-label="Close" onclick={onclose}>
            {#snippet icon()}<Glyph name="close" />{/snippet}
        </RoundButton>
        <span class="space"></span>
        <RoundButton aria-label="Link to another note" aria-haspopup="menu" onclick={link}>
            {#snippet icon()}<Glyph name="link" />{/snippet}
        </RoundButton>
        <RoundButton aria-label="Add a picture" onclick={() => picture.click()}>
            {#snippet icon()}<Glyph name="image" />{/snippet}
        </RoundButton>
        <input bind:this={picture} type="file" accept="image/*" onchange={attach} hidden />
    </div>
    {#if unsaved}
        <p class="problem" role="alert">This idea was not saved.</p>
    {/if}
{/snippet}

{#snippet where()}
    <button type="button" class="where" aria-haspopup="menu" onclick={pickRepo}>
        {#if repo}
            <span class="leaf" style:background={RepoMark.of(repo.settings.color)}></span>
            <span class="name">{repo.name} / {repo.settings.inbox_folder}</span>
            {#if !fixed}<Glyph name="down" color="var(--color-quiet)" />{/if}
        {/if}
    </button>
{/snippet}

<section class="idea" aria-label="Idea">
    <IdeaSheet {onclose} onsave={onclose} {tools} {where}>
        <div
            class="area"
            bind:this={area}
            contenteditable="plaintext-only"
            role="textbox"
            tabindex="0"
            aria-multiline="true"
            aria-label="Idea"
            spellcheck="true"
            oninput={read}
        ></div>
    </IdeaSheet>
</section>

<style>
    .idea {
        position: fixed;
        inset: 0;
        z-index: var(--layer-menu);
    }

    .tools {
        --round-size: var(--size-44);
        --glyph-size: var(--size-22);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
    }

    .space {
        flex: 1;
    }

    .area {
        min-height: var(--height-idea-text);
        max-height: 40vh;
        overflow: auto;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        outline: 0;
    }

    .where {
        --glyph-size: var(--size-16);
        display: flex;
        align-items: center;
        gap: var(--size-8);
        max-width: 100%;
        min-height: var(--size-touch);
    }

    .leaf {
        flex: none;
        width: var(--size-15);
        height: var(--size-15);
        border-radius: var(--size-20) var(--size-20) var(--size-20) var(--size-4);
    }

    .name {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .problem {
        margin: 0;
        padding: 0 var(--size-10);
        color: var(--color-sun);
        font-size: var(--type-13);
    }
</style>
