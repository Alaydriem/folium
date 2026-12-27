<script lang="ts">
    import { untrack, type Component } from "svelte";
    import { ScreenContext } from "../../components/shell/ScreenContext";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        screen: Component<any>;
        props: Record<string, unknown>;
    }
    let { services, screen: Screen, props }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        ScreenContext.provide(
            new ScreenContext(services, () => ({ tabId: "one", repoId: "sample", path: "" })),
        );
    });
</script>

<Screen {...props} />
