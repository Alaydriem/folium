<script lang="ts">
    import { onDestroy, onMount } from "svelte";
    import { get } from "svelte/store";
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { InsertChoice } from "../../js/app/editor/InsertChoice";
    import { NewNote } from "../../js/app/editor/NewNote";
    import type { MenuEntry } from "../../js/app/overlay/Menu";
    import type { PickerChoice } from "../../js/app/search/PickerChoice";
    import Picker from "../search/Picker.svelte";
    import IdeaSheet from "../look/panels/IdeaSheet.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import { RepoMark } from "../shell/RepoMark";
    import { NotebookChoice } from "../shell/NotebookChoice";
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

    // An idea has to go somewhere, also when no notebook is shown or open.
    function first(): string {
        const all = get(repos);
        const last = get(current);
        const picked = NotebookChoice.of(
            all,
            last,
            get(services.shown.shown),
            get(services.opened.open),
        );
        return picked ?? all.find((repo) => !repo.missing)?.id ?? last ?? "";
    }

    let chosen = $state(first());
    const repo = $derived($repos.find((entry) => entry.id === chosen));
    let text = $state("");
    let unsaved = $state(false);
    let why = $state("");
    // A file that exists stays in its repo.
    let fixed = $state(false);
    // One field, so that the first line can look like a title and stay part of the text.
    let area: HTMLDivElement;
    // Where the cursor was last, for a link or a picture that is chosen outside the field.
    let cursor: Range | null = null;
    let picture: HTMLInputElement;
    let made: PhoneIdeaDraft | null = null;

    // The notebook for ideas is read first, so that no file is made in another one.
    let settled = false;
    let picked = false;
    const ready = api
        .getAppSettings()
        .then((app) => {
            const wanted = get(repos).find((repo) => repo.id === app.ideas_repo && !repo.missing);
            if (wanted && !picked) chosen = wanted.id;
        })
        .catch(() => warn("the notebook for ideas was not read"))
        .finally(() => {
            settled = true;
            changed();
        });

    function draft(): PhoneIdeaDraft {
        return (made ??= new PhoneIdeaDraft(api, chosen, (ok, reason) => {
            unsaved = !ok;
            why = reason;
            if (ok) fixed = true;
        }));
    }

    function save(): void {
        // A failed save shows on the page, and the next letter tries again.
        void made?.flush().catch(() => {});
    }

    function changed(): void {
        if (settled && chosen) draft().write(text);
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

    // The field takes the focus, and the cursor its old place.
    function restore(at: Range | null = cursor): void {
        area.focus();
        const selection = window.getSelection();
        if (at) {
            selection?.removeAllRanges();
            selection?.addRange(at);
        }
    }

    function insert(part: string, at: Range | null = cursor): void {
        restore(at);
        // Keeps the undo of the field, and tells it as typing does.
        document.execCommand("insertText", false, part);
    }

    function pickRepo(event: MouseEvent): void {
        if (fixed) return;
        const there = $repos.filter((repo) => !repo.missing);
        const entries: MenuEntry[] = there.map((entry) => ({
            label: entry.name,
            icon: "repo",
            on: entry.id === chosen,
            pick: () => {
                picked = true;
                if (entry.id === chosen) return;
                const first = chosen;
                void made?.discard().catch(async () => {
                    await warn("an idea was left in its first notebook", { repo_id: first });
                });
                chosen = entry.id;
                made = null;
                fixed = false;
                unsaved = false;
                changed();
            },
        }));
        overlays.contextMenu.open(event, "Notebooks", entries);
    }

    // Where the picker looks from: the idea, or the folder where it goes while it has no file.
    let picking = $state<string | null>(null);

    function link(): void {
        picking = made?.path ?? [repo?.settings.inbox_folder, ".idea.md"].filter(Boolean).join("/");
    }

    function closePicker(): void {
        restore();
        picking = null;
    }

    // Chosen words stay as those of the link. Where they cannot, the link goes after them.
    function write(choice: PickerChoice, at: Range | null): void {
        // A line end of the field can be an element, which the text of the range leaves out.
        const lines = at?.cloneContents().querySelector("br, div");
        const kept =
            at && !at.collapsed && !lines ? InsertChoice.over(at.toString(), choice) : null;
        if (kept === null) at?.collapse(false);
        insert(kept ?? InsertChoice.link(choice) ?? "", at);
    }

    async function choose(choice: PickerChoice): Promise<void> {
        const from = picking!;
        picking = null;
        if (choice.kind === "hit") return write(choice, cursor?.cloneRange() ?? null);
        restore();
        // A range of the page moves with the text that is typed while the note is made.
        const at = cursor?.cloneRange() ?? null;
        const asked = { api, repoId: chosen, notePath: from, name: choice.name };
        const failed = (message: string) => overlays.toast.show(message);
        const made = await NewNote.make(asked, failed);
        const target = made && (await NewNote.target(asked, made.path, failed));
        if (target === null) return;
        if (area.isConnected) write({ kind: "new", name: target }, at);
        else overlays.toast.show("The note was made, but no link was written.");
    }

    $effect(() => {
        if (picking !== null) return phone?.over(closePicker);
    });

    // A picture lies beside its note, so the idea needs a file first.
    async function attach(): Promise<void> {
        const file = picture.files?.[0];
        picture.value = "";
        if (!file) return;
        await ready;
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
            await ready;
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
        () => ready.then(() => made?.flush()),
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
        // A link can take the page away with no question, so a text that is not saved is offered.
        void ready
            .then(() => made?.close())
            .catch(() => {
                if (!text.trim()) return;
                return services.lost.offer(chosen, made?.path ?? "", "The idea", text);
            });
    });
</script>

<svelte:document onselectionchange={keep} />

{#snippet tools()}
    <div class="tools">
        <RoundButton aria-label="Close" onclick={onclose}>
            {#snippet icon()}<Glyph name="close" />{/snippet}
        </RoundButton>
        <span class="space"></span>
        <RoundButton aria-label="Link to another note" aria-haspopup="dialog" onclick={link}>
            {#snippet icon()}<Glyph name="link" />{/snippet}
        </RoundButton>
        <RoundButton aria-label="Add a picture" onclick={() => picture.click()}>
            {#snippet icon()}<Glyph name="image" />{/snippet}
        </RoundButton>
        <input bind:this={picture} type="file" accept="image/*" onchange={attach} hidden />
    </div>
    {#if unsaved}
        <p class="problem" role="alert">
            This idea was not saved{why ? `: ${why}` : "."}
        </p>
    {/if}
{/snippet}

{#snippet where()}
    <button type="button" class="where" aria-haspopup="menu" onclick={pickRepo}>
        {#if repo}
            <RepoSign color={RepoMark.of(repo.settings)} icon={RepoDye.shownIcon(repo.settings)} />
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

{#if picking !== null}
    <Picker
        repoId={chosen}
        fromPath={picking}
        start="notes"
        linkOnly
        onpick={choose}
        onclose={closePicker}
    />
{/if}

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
        --mark-size: var(--size-15);
        --glyph-size: var(--size-16);
        display: flex;
        align-items: center;
        gap: var(--size-8);
        max-width: 100%;
        min-height: var(--size-touch);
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
