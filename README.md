<div align="center">
  <img src=".github/assets/banner.svg" alt="Folium, a notebook for your ideas" width="100%">
  <p>
    <img alt="Windows" src="https://img.shields.io/badge/Windows-24483A?style=for-the-badge&labelColor=24483A">
    <img alt="macOS" src="https://img.shields.io/badge/macOS-24483A?style=for-the-badge&labelColor=24483A">
    <img alt="Linux" src="https://img.shields.io/badge/Linux-24483A?style=for-the-badge&labelColor=24483A">
    <img alt="iOS" src="https://img.shields.io/badge/iOS-24483A?style=for-the-badge&labelColor=24483A">
    <img alt="Android" src="https://img.shields.io/badge/Android-24483A?style=for-the-badge&labelColor=24483A">
  </p>
  <p>
    <strong>Your notebook for living ideas</strong><br>
    Plain text notes, enriched by assets and artifacts. Write them, link them, put live pages inside them, and sync them with your own git server.
  </p>
</div>

![A note beside a live HTML page in split view](.github/assets/split-view.webp)

## What is Folium?

Folium is a living notebook, designed to work with plain text markdown files and enriched to support photos, and artifacts in an easy to use and easy to read UI. Use it to:
- Collect notes on projects (like a garden, or a woodworking project, or an app design)
- Write a book
- Read your agents transcripts, plans, and notes

| Part | What you get |
|---|---|
| **Write** | Write using plain markdown, but preview and read as finished text. Tables, checklists, code blocks, pictures, links - all as plain markdown.Markdown that looks finished while you type: tables, checklists, code, pictures and links. The file stays plain text. |
| **Artifacts** | Embed rich HTML pages run live inside a note and as a separate tab. Group assets and artifacts together to see them all in one simple interface. |
| **Graph** | Link related notes and ideas together - what goes in your garden bed, how characters related to each other in a story, your project progress and even track your agentic tools progress and notes. |
| **Search** | Search by name and file contents. |
| **Sync** | Each notebook is a git repository. Folium syncs it with the git server you choose, and uses standard git tracking to resolve conflicts. |
| **History** | Look at older versions of a note and bring one back. Deleted notes stay in the trash for 30 days, separate from your Git repository |

## See how your notes connect

![The graph of a garden notebook, with one color for each folder](.github/assets/graph.webp)

## The same notebook on your phone

<div align="center">
  <img src=".github/assets/phone-note.webp" alt="A note at phone size" width="38%">
  &nbsp;&nbsp;
  <img src=".github/assets/phone-graph.webp" alt="The graph at phone size" width="38%">
</div>

## Your notes stay yours

- **No account and no ads.** Repositories stay on your phone. Optionally connect to a git repo to keep your notes backed up and synced.
- **No surprise edits.** Folium changes a note only when you do something, such as rename a note that others link to.
- **No silent mass deletion.** Sync stops and asks before it deletes many files.

Read the full [privacy statement](PRIVACY_STATEMENT.md).

## Get Folium

| System | Needs |
|---|---|
| Windows | Windows 10 or 11 |
| macOS | 26 or later |
| Linux | AppImage or `.deb`, x86_64 and arm64 |
| iOS | 18 or later |
| Android | 11 or later |

## Build it

You need [mise](https://mise.jdx.dev), [Rust](https://rustup.rs), [PowerShell 7](https://github.com/PowerShell/PowerShell) and [cargo-nextest](https://nexte.st).

```sh
mise trust
mise run setup
mise run preflight
mise run dev-client
```

`mise tasks` lists all the other tasks, such as `test-client`, `build-client` and `build-android`.

| Folder | Holds |
|---|---|
| `client/` | The app: [Tauri 2](https://tauri.app) and Rust, with [Svelte 5](https://svelte.dev) for the screens |
| `common/` | The types that the parts share |
| `server/` | The optional sync server, which tells your other devices that there is something new. It never gets your notes. |

---

<div align="center">
  <img src="client/static/images/folium-mark.svg" alt="" width="48"><br>
  <sub>Made by <a href="https://www.erianna.com">Charles R. Portwood II</a></sub>
</div>
