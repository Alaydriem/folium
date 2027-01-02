<script lang="ts">
    import { onMount } from "svelte";
    import type { AppSettings } from "../../js/bindings/AppSettings";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import Switch from "../look/parts/Switch.svelte";
    import { ShellContext } from "../shell/ShellContext";

    const uid = $props.id();
    const { api, overlays } = ShellContext.use();

    // The settings as they were last read or saved. Undefined until they are read.
    let saved = $state<AppSettings>();
    let installation = $state("");
    let failure = $state("");

    // The start of the ID, which is enough to tell one from another.
    const short = $derived(
        installation && `${installation.slice(0, 4)}-${installation.slice(4, 8)}`,
    );

    onMount(async () => {
        try {
            saved = await api.getAppSettings();
            installation = await api.installationId();
        } catch (error) {
            failure = String(error);
        }
    });

    // The last change. The next one starts when it is done, so it reads its result.
    let changed: Promise<void> = Promise.resolve();

    function keep(change: Partial<Pick<AppSettings, "crash_reports" | "usage_data">>): void {
        changed = changed.then(async () => {
            failure = "";
            try {
                saved = await api.getAppSettings();
                saved = await api.setAppSettings({ ...saved, ...change });
            } catch (error) {
                failure = String(error);
            }
        });
    }

    // The whole ID, of which the screen shows only the start.
    async function copy(): Promise<void> {
        try {
            await navigator.clipboard.writeText(installation);
            overlays.toast.show("Copied");
        } catch {
            overlays.toast.show("Could not copy.");
        }
    }

    async function renew(): Promise<void> {
        failure = "";
        try {
            installation = await api.renewInstallationId();
        } catch (error) {
            failure = String(error);
        }
    }
</script>

<div class="privacy">
    <RowGroup label="Privacy">
        <SettingLine
            id="{uid}-crashes"
            title="Send crash reports"
            text="What failed and where in the code."
        >
            {#snippet end()}
                <Switch
                    label="Send crash reports"
                    on={saved?.crash_reports ?? false}
                    disabled={!saved}
                    aria-describedby="{uid}-crashes-text"
                    onchange={(on) => keep({ crash_reports: on })}
                />
            {/snippet}
        </SettingLine>
        <SettingLine
            id="{uid}-usage"
            title="Share usage data"
            text="That Folium is used, clones, sync servers."
        >
            {#snippet end()}
                <Switch
                    label="Share usage data"
                    on={saved?.usage_data === true}
                    disabled={!saved}
                    aria-describedby="{uid}-usage-text"
                    onchange={(on) => keep({ usage_data: on })}
                />
            {/snippet}
        </SettingLine>
        <SettingLine text="Installation ID {short}">
            {#snippet beside()}
                <RoundButton
                    aria-label="Copy the Installation ID"
                    disabled={!installation}
                    onclick={() => void copy()}
                >
                    {#snippet icon()}<Glyph name="copy" color="currentColor" />{/snippet}
                </RoundButton>
            {/snippet}
            {#snippet end()}
                <PillButton kind="quiet" label="Make a new one" onclick={() => void renew()} />
            {/snippet}
        </SettingLine>
        {#if failure}<p role="alert">{failure}</p>{/if}
    </RowGroup>
</div>

<style>
    /* Making a new ID is a small thing, so it reads as a link and not as a button. */
    .privacy :global(.pill) {
        background: transparent;
        color: var(--color-accent);
    }

    /* It goes to its own line there, where its words start with the other words. */
    @container folium (max-width: 559.98px) {
        .privacy :global(.pill) {
            padding-inline: 0;
        }
    }

    p {
        margin: 0;
        padding: var(--size-14) var(--size-20);
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }
</style>
