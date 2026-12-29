<script lang="ts">
    import { onMount, untrack } from "svelte";
    import type { RelayStatus } from "../../js/bindings/RelayStatus";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { ShellContext } from "../shell/ShellContext";

    const services = ShellContext.use();
    const { api } = services;
    const { paused } = services.repos;
    // How often the page asks how the connection stands.
    const EVERY = 1000;

    // The server that is joined, or null. Undefined until it is read.
    let joined = $state<string | null>();
    let status = $state<RelayStatus>({ state: { kind: "Off" }, repos_left_out: 0 });
    let address = $state("");
    let code = $state("");
    let next = $state("");
    let outcome = $state("");
    let failure = $state("");
    // Why the last read failed. A good read takes it away.
    let unread = $state("");
    let busy = $state(false);

    const host = $derived(joined?.replace(/^https?:\/\//, "") ?? "");
    // A device that the server removed, or whose key is gone, can only join again.
    const again = $derived(!$paused && status.state.kind === "Failed" && status.state.join_again);
    const words = $derived.by(() => {
        // With all sync off there is no connection, so neither its state nor a fault is told.
        if ($paused) return "Sync of all notebooks is off";
        switch (status.state.kind) {
            case "Connected":
                return `Connected to ${host}`;
            case "Connecting":
                return `Connecting to ${host}`;
            case "Failed":
                return status.state.reason;
            default:
                return `Joined ${host}`;
        }
    });

    // A join again starts from the address that is known, such as the one of a backup.
    $effect(() => {
        const known = joined;
        if (again && known) untrack(() => (address ||= known));
    });

    async function read(): Promise<void> {
        const app = await api.getAppSettings();
        joined = app.relay_address;
        if (joined) status = await api.relayState();
    }

    async function run(step: () => Promise<void>): Promise<void> {
        if (busy) return;
        busy = true;
        failure = "";
        outcome = "";
        try {
            await step();
        } catch (error) {
            failure = String(error);
        } finally {
            busy = false;
        }
    }

    function join(): void {
        void run(async () => {
            await api.joinRelay(address.trim() || (joined ?? ""), code.trim());
            code = next = "";
            await read();
        });
    }

    function leave(): void {
        void run(async () => {
            const told = await api.leaveRelay();
            address = next = "";
            status = { state: { kind: "Off" }, repos_left_out: 0 };
            await read();
            if (!told) {
                outcome =
                    "This device left. The server could not be reached, " +
                    "so it still knows this device.";
            }
        });
    }

    function add(): void {
        void run(async () => {
            next = await api.relayDeviceCode();
        });
    }

    onMount(() => {
        const look = () =>
            void read().then(
                () => (unread = ""),
                (error) => (unread = String(error)),
            );
        const seen = () => document.visibilityState === "visible";
        // A window that comes back does not wait for the next read.
        const shown = () => {
            if (seen()) look();
        };
        look();
        const timer = setInterval(() => {
            if (joined && !busy && seen()) look();
        }, EVERY);
        document.addEventListener("visibilitychange", shown);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", shown);
        };
    });
</script>

<RowGroup label="Sync server (optional)">
    <SettingLine
        text="Your other devices see a change in seconds, at most in about a minute. The server never gets your notes."
    />
    {#if joined}
        <SettingLine
            title={words}
            text={status.repos_left_out
                ? `The server takes 100 notebooks. ${status.repos_left_out} more are checked ` +
                  "on the usual schedule."
                : ""}
        >
            {#snippet end()}
                <div class="entry">
                    {#if !again}
                        <PillButton
                            kind="quiet"
                            label="Add a device"
                            disabled={busy}
                            onclick={add}
                        />
                    {/if}
                    <PillButton kind="danger" label="Leave" disabled={busy} onclick={leave} />
                </div>
            {/snippet}
        </SettingLine>
        {#if next}
            <SettingLine
                title="Code for one more device"
                text="Type it on the other device. It works once, for 10 minutes."
            >
                {#snippet end()}<span class="code">{next}</span>{/snippet}
            </SettingLine>
        {/if}
    {/if}
    {#if joined === null || again}
        <SettingLine title={again ? "Join again" : "Join a server"} text={outcome}>
            {#snippet end()}
                <form
                    class="join"
                    onsubmit={(event) => {
                        event.preventDefault();
                        join();
                    }}
                >
                    <span class="box">
                        <InputField
                            kind="address"
                            label="Server address"
                            placeholder="https://sync.example.org"
                            autocomplete="off"
                            bind:value={address}
                        >
                            {#snippet icon()}<Glyph name="link" />{/snippet}
                        </InputField>
                    </span>
                    <span class="box">
                        <InputField
                            kind="code"
                            label="Invite code"
                            placeholder="Invite code"
                            autocomplete="off"
                            bind:value={code}
                        >
                            {#snippet icon()}<Glyph name="lock" />{/snippet}
                        </InputField>
                    </span>
                    <PillButton
                        kind="quiet"
                        type="submit"
                        label="Join"
                        disabled={busy || !code.trim() || !(address.trim() || again)}
                    />
                </form>
            {/snippet}
        </SettingLine>
    {/if}
    {#if failure || unread}
        <p role="alert">{failure || unread}</p>
    {/if}
</RowGroup>

<style>
    .entry {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-8);
        max-width: 100%;
    }

    .join {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--size-12);
        width: var(--width-setting);
        max-width: 100%;
    }

    .box {
        display: block;
        width: 100%;
    }

    .code {
        color: var(--color-ink);
        font-family: var(--font-mono);
        font-size: var(--type-19);
        overflow-wrap: anywhere;
        user-select: all;
    }

    p {
        margin: 0;
        padding: var(--size-14) var(--size-20);
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }
</style>
