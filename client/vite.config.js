import { copyFileSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import adapter from "@sveltejs/adapter-static";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";

const host = process.env.TAURI_DEV_HOST;

// Origins allowed to read the dev server cross-origin: Vite's own default (localhost and its
// subdomains, which covers Android's `http://tauri.localhost`), the iOS webview, and a device
// that dials TAURI_DEV_HOST. Anything wider lets an unrelated page read the dev bundle.
const DEV_ORIGINS = [
    /^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/,
    "tauri://localhost",
    ...(host ? [`http://${host}:1420`] : []),
];

// The maps by which Sentry names the lines of the page. The app holds every file of the built page
// in its program, so the maps are moved out before that, each beside a copy of its script.
class SourceMaps {
    static #folder = fileURLToPath(new URL("../target/sourcemaps/", import.meta.url));

    // Only the release builds of the server ask for them.
    static wanted = process.env.FOLIUM_SOURCEMAPS === "1";

    /** @returns {import("vite").Plugin} */
    static plugin() {
        return {
            name: "folium-source-maps",
            apply: () => SourceMaps.wanted,
            applyToEnvironment: (environment) => environment.name === "client",
            buildStart: () => rmSync(SourceMaps.#folder, { recursive: true, force: true }),
            writeBundle: {
                order: "post",
                handler: (options, bundle) =>
                    SourceMaps.#move(String(options.dir), Object.keys(bundle)),
            },
        };
    }

    /**
     * @param {string} output
     * @param {string[]} names
     */
    static #move(output, names) {
        for (const map of names.filter((name) => name.endsWith(".js.map"))) {
            const script = map.slice(0, -".map".length);
            mkdirSync(dirname(join(SourceMaps.#folder, map)), { recursive: true });
            copyFileSync(join(output, script), join(SourceMaps.#folder, script));
            renameSync(join(output, map), join(SourceMaps.#folder, map));
        }
    }
}

// https://vitejs.dev/config/
export default defineConfig(async () => ({
    plugins: [
        sveltekit({
            preprocess: vitePreprocess(),
            // Tauri has no Node.js server, so the app is prerendered.
            adapter: adapter(),
            // An update arrives as a new binary; the bundle never changes under a running app.
            version: { pollInterval: 0 },
        }),
        SourceMaps.plugin(),
    ],

    build: {
        // No line in a script names its map.
        sourcemap: SourceMaps.wanted ? /** @type {const} */ ("hidden") : false,
        // Android 11 WebView is Chrome 87 to 90.
        target: ["es2020", "chrome87"],
    },

    // Route nodes are imported dynamically, so the scanner does not reach their imports at
    // start. A dependency found on the first navigation reloads the page in the middle of it.
    optimizeDeps: {
        include: [
            "@tauri-apps/api/core",
            "@tauri-apps/api/event",
            "@tauri-apps/plugin-os",
            "@tauri-apps/plugin-store",
            "@codemirror/autocomplete",
            "@codemirror/commands",
            "@codemirror/lang-markdown",
            "@codemirror/language",
            "@codemirror/language-data",
            "@codemirror/search",
            "@codemirror/state",
            "@codemirror/view",
            "@lezer/highlight",
            "@lezer/markdown",
            "d3-force",
            "d3-quadtree",
        ],
    },

    // Keep Rust errors on screen.
    clearScreen: false,
    server: {
        // Tauri expects a fixed port.
        port: 1420,
        strictPort: true,
        cors: { origin: DEV_ORIGINS },
        // Every interface: a host with two addresses can receive on either one.
        host: host ? true : false,
        hmr: host
            ? {
                  protocol: "ws",
                  host,
                  port: 1421,
              }
            : undefined,
        watch: {
            ignored: ["**/src-tauri/**"],
        },
    },
}));
