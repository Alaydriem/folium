<script lang="ts">
    import { onMount, untrack, type Snippet } from "svelte";
    import { RestartOffer } from "../../js/app/RestartOffer";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import Switch from "../look/parts/Switch.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import BackgroundSetting from "./BackgroundSetting.svelte";
    import FileOrderSetting from "./FileOrderSetting.svelte";
    import MarkdownSettings from "./MarkdownSettings.svelte";
    import SettingSelect from "./SettingSelect.svelte";
    import NoteWidthSetting from "./NoteWidthSetting.svelte";
    import PrivacySetting from "./PrivacySetting.svelte";
    import SyncServerSetting from "./SyncServerSetting.svelte";

    interface Props {
        services: ShellServices;
        // The list of notebooks and the ways to add one.
        notebooks: Snippet;
        // The notebooks of a backup that are not on this device, while there are any.
        waiting?: Snippet;
        // False while the page is not seen.
        shown: boolean;
    }
    let { services, notebooks, waiting, shown }: Props = $props();

    const id = $props.id();
    const { paused } = untrack(() => services.repos);
    // True while the step for name and email stands over the window.
    const asking = untrack(() => services.repos.author.wanted);

    let device = $state("");
    let marks = $state(false);
    let external = $state(false);
    let author = $state("");
    let email = $state("");
    let failure = $state("");
    // The notebook for ideas, or empty for the one used last.
    let ideas = $state("");
    const notebookList = untrack(() => services.repos.repos);
    // A notebook that was removed counts as none.
    const ideasShown = $derived($notebookList.some((repo) => repo.id === ideas) ? ideas : "");
    let page: HTMLElement;
    // Counts what was saved here, so that a read that began before does not bring back the old.
    let saves = 0;
    let unsaved = false;

    async function rename(name: string): Promise<void> {
        saves++;
        try {
            await services.repos.setDeviceName(name.trim() || device);
            device = name.trim() || device;
        } catch (error) {
            failure = String(error);
        }
    }

    async function keepIdeas(id: string): Promise<void> {
        failure = "";
        saves++;
        try {
            const app = await services.api.getAppSettings();
            await services.api.setAppSettings({ ...app, ideas_repo: id || null });
            ideas = id;
        } catch (error) {
            failure = String(error);
        }
    }

    async function saveAuthor(): Promise<void> {
        failure = "";
        saves++;
        try {
            await services.repos.author.save(author, email);
            unsaved = false;
        } catch (error) {
            unsaved = true;
            failure = String(error);
        }
    }

    async function showMarks(on: boolean): Promise<void> {
        failure = "";
        try {
            await services.repos.setShowMarks(on);
            marks = on;
        } catch (error) {
            failure = String(error);
        }
    }

    async function allSync(on: boolean): Promise<void> {
        failure = "";
        try {
            await services.repos.setSyncPaused(!on);
        } catch (error) {
            failure = String(error);
        }
    }

    function typing(label: string): boolean {
        const focused = document.activeElement;
        return !!focused && page.contains(focused) && focused.getAttribute("aria-label") === label;
    }

    // Name and email can also be given in the Sync tab and in the first step, so they are read
    // again each time the page is seen.
    async function read(): Promise<void> {
        const before = saves;
        try {
            const app = await services.repos.appSettings();
            const found = await services.repos.author.suggested();
            if (before !== saves) return;
            marks = app.show_marks;
            external = app.external_content;
            ideas = app.ideas_repo ?? "";
            if (!typing("Name of this device")) device = app.device_name;
            if (unsaved) return;
            if (!typing("Your name")) author = found.name ?? "";
            if (!typing("Your email address")) email = found.email ?? "";
        } catch (error) {
            failure = String(error);
        }
    }

    $effect(() => {
        if (shown && !$asking) untrack(() => void read());
    });

    async function allowExternal(on: boolean): Promise<void> {
        failure = "";
        try {
            const app = await services.api.getAppSettings();
            await services.api.setAppSettings({ ...app, external_content: on });
            external = on;
            page.dispatchEvent(new CustomEvent(RestartOffer.CHANGED, { bubbles: true }));
        } catch (error) {
            failure = String(error);
        }
    }

    // A page can allow external content while this screen is open and hidden.
    onMount(() => {
        const again = () => {
            void services.api
                .getAppSettings()
                .then((app) => (external = app.external_content))
                .catch((error) => (failure = String(error)));
        };
        window.addEventListener(RestartOffer.CHANGED, again);
        return () => window.removeEventListener(RestartOffer.CHANGED, again);
    });
</script>

<section class="device" aria-labelledby="{id}-title" bind:this={page}>
    <header>
        <h1 id="{id}-title">Settings</h1>
        <p>For this device. Each notebook has its own settings in its menu.</p>
    </header>
    {#if failure}<p class="failure" role="alert">{failure}</p>{/if}

    {@render waiting?.()}

    <RowGroup label="This device">
        <SettingLine title="Name of this device" text="Shows in history and in conflicts.">
            {#snippet end()}
                <span class="box">
                    <InputField
                        label="Name of this device"
                        placeholder=""
                        value={device}
                        onchange={(event) => rename(event.currentTarget.value)}
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </span>
            {/snippet}
        </SettingLine>
        <SettingLine title="Your name" text="Git writes it into every change that you sync.">
            {#snippet end()}
                <span class="box">
                    <InputField
                        label="Your name"
                        placeholder=""
                        value={author}
                        onchange={(event) => {
                            author = event.currentTarget.value;
                            void saveAuthor();
                        }}
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </span>
            {/snippet}
        </SettingLine>
        <SettingLine title="Your email address">
            {#snippet end()}
                <span class="box">
                    <InputField
                        kind="email"
                        label="Your email address"
                        placeholder=""
                        value={email}
                        onchange={(event) => {
                            email = event.currentTarget.value;
                            void saveAuthor();
                        }}
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </span>
            {/snippet}
        </SettingLine>
        {#if services.platform.mobile}
            <SettingLine title="New ideas go to" text="Into the Inbox of this notebook.">
                {#snippet end()}
                    <SettingSelect
                        label="New ideas go to"
                        value={ideasShown}
                        options={[
                            { value: "", label: "The one used last" },
                            ...$notebookList.map((repo) => ({ value: repo.id, label: repo.name })),
                        ]}
                        onchange={keepIdeas}
                    />
                {/snippet}
            </SettingLine>
        {:else}
            <BackgroundSetting choice="start" />
        {/if}
    </RowGroup>

    {#if !services.platform.mobile}
        <RowGroup label="When you close the window">
            <BackgroundSetting choice="keep" />
        </RowGroup>
    {/if}

    <RowGroup label="Notes">
        <NoteWidthSetting />
        <FileOrderSetting />
        <SettingLine
            id="{id}-marks"
            title="Show Markdown marks at the cursor"
            text="Shows signs such as ** and # where the cursor is."
        >
            {#snippet end()}
                <Switch
                    label="Show Markdown marks at the cursor"
                    on={marks}
                    aria-describedby="{id}-marks-text"
                    onchange={showMarks}
                />
            {/snippet}
        </SettingLine>
    </RowGroup>

    <div data-part="sync">
        <RowGroup label="Sync">
            <SettingLine
                id="{id}-all"
                title="Sync all notebooks"
                text="Hidden notebooks sync too. You can turn off one notebook in its own settings."
            >
                {#snippet end()}
                    <Switch
                        label="Sync all notebooks"
                        on={!$paused}
                        aria-describedby="{id}-all-text"
                        onchange={allSync}
                    />
                {/snippet}
            </SettingLine>
        </RowGroup>
    </div>

    <SyncServerSetting />

    <RowGroup label="Pages">
        <SettingLine
            id="{id}-external"
            title="Allow pages to load external content"
            text="Off: a page in a notebook cannot reach the internet."
        >
            {#snippet end()}
                <Switch
                    label="Allow pages to load external content"
                    on={external}
                    aria-describedby="{id}-external-text"
                    onchange={allowExternal}
                />
            {/snippet}
        </SettingLine>
    </RowGroup>

    <PrivacySetting />

    {#if !services.platform.mobile}
        <MarkdownSettings />
    {/if}

    <div data-part="notebooks">
        {@render notebooks()}
    </div>
</section>

<style>
    .device {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
        min-width: 0;
    }

    header {
        padding-left: var(--size-8);
    }

    h1 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-32);
        font-weight: 700;
        line-height: var(--size-38);
    }

    header p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-15);
        line-height: var(--leading-22);
    }

    .failure {
        margin: 0;
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }

    /* A wide control goes under its words when there is no room beside them. */
    .device :global(.setting) {
        flex-wrap: wrap;
        row-gap: var(--size-8);
    }

    .device :global(.setting > .words) {
        min-width: var(--size-200);
    }

    .box {
        display: block;
        width: var(--width-setting);
        max-width: 100%;
    }

    /* The top bar of a phone names the page. */
    @container folium (max-width: 559.98px) {
        h1 {
            display: none;
        }
    }
</style>
