import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";

export default defineConfig({
    plugins: [svelte()],
    resolve: {
        // SvelteKit's own plugin is not in this pipeline, so its ambient modules come from stubs.
        alias: {
            "$app/navigation": fileURLToPath(
                new URL("./src/test/kit/navigation.ts", import.meta.url),
            ),
            "$app/state": fileURLToPath(new URL("./src/test/kit/state.ts", import.meta.url)),
        },
        // Without this Svelte resolves to its server build and mount() throws.
        conditions: ["browser"],
    },
    test: {
        environment: "happy-dom",
        setupFiles: ["./src/test/setup.ts"],
        include: ["src/**/*.test.ts"],
        coverage: {
            provider: "v8",
            reporter: ["text-summary", "lcov"],
            reportsDirectory: "./coverage",
            all: true,
            include: ["src/**/*.{ts,svelte}"],
            exclude: ["src/js/bindings/**", "src/test/**", "src/**/*.d.ts"],
        },
    },
});
