use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::SystemTime;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use common::request::{AddFileRequest, MergeRequest, SaveRequest};
use common::response::SaveOutcome;
use common::structs::{LineEnd, RepoPath, TextEdit};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::{MemoryHost, SyncHostType};
use folium_lib::services::links::RepoIndex;
use folium_lib::services::look::LookService;
use tempfile::TempDir;

// The app with no notebook, and one file of a folder that is none.
struct OutsideFile {
    dir: TempDir,
    top: PathBuf,
    core: SyncCore,
    id: String,
    path: RepoPath,
}

impl OutsideFile {
    const BYTES: &'static [u8] = b"\xef\xbb\xbf# Beds\r\n\r\nfirst line\r\nlast line\r\n";

    fn new(name: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path().join("soil-logger");
        fs::create_dir_all(top.join("docs")).unwrap();
        fs::create_dir_all(top.join(".git")).unwrap();
        let file = top.join("docs").join(name);
        fs::write(&file, Self::BYTES).unwrap();
        let paths = AppPaths::new(dir.path().join("data"), dir.path().join("cache"));
        let core = SyncCore::new(
            paths,
            Arc::new(TokenStore::memory()),
            Arc::new(SyncHostType::Memory(MemoryHost::new())),
        );
        let (id, path) = core.repos.outside().place_of(&file).unwrap();
        Self {
            dir,
            top,
            core,
            id,
            path,
        }
    }

    fn file(&self) -> PathBuf {
        self.path.to_path(&self.top)
    }

    fn bytes(&self) -> Vec<u8> {
        fs::read(self.file()).unwrap()
    }

    // Every entry of the top folder, itself too, with its size and time.
    fn entries(&self) -> BTreeMap<PathBuf, (u64, SystemTime)> {
        walkdir::WalkDir::new(&self.top)
            .into_iter()
            .map(|entry| {
                let entry = entry.unwrap();
                // Not the listing of the folder, which Windows brings up to date late.
                let metadata = fs::metadata(entry.path()).unwrap();
                let relative = entry.path().strip_prefix(&self.top).unwrap().to_path_buf();
                (relative, (metadata.len(), metadata.modified().unwrap()))
            })
            .collect()
    }

    fn names(&self) -> Vec<PathBuf> {
        self.entries().into_keys().collect()
    }

    fn edit(text: &str, old: &str, new: &str) -> TextEdit {
        let from = text[..text.find(old).unwrap()].encode_utf16().count() as u32;
        TextEdit {
            from,
            to: from + old.encode_utf16().count() as u32,
            insert: new.to_string(),
        }
    }

    fn save_request(&self, base_version: String, edits: Vec<TextEdit>) -> SaveRequest {
        SaveRequest {
            path: self.path.clone(),
            base_version,
            edits,
        }
    }

    fn merge_request(&self, base_text: &str, my_text: &str) -> MergeRequest {
        MergeRequest {
            path: self.path.clone(),
            base_text: base_text.to_string(),
            my_text: my_text.to_string(),
            line_end: LineEnd::CrLf,
            bom: true,
        }
    }
}

#[tokio::test]
async fn open_gives_the_text_and_leaves_the_folder_as_it_was() {
    let outside = OutsideFile::new("probe.md");
    let before = outside.entries();

    let document = outside
        .core
        .files
        .open(&outside.id, outside.path.clone())
        .await
        .unwrap();

    assert_eq!(document.text, "# Beds\n\nfirst line\nlast line\n");
    assert_eq!(document.line_end, LineEnd::CrLf);
    assert!(document.bom);
    assert_eq!(outside.entries(), before);
}

#[tokio::test]
async fn markdown_names_in_any_case_open() {
    for name in ["NOTES.MD", "notes.Markdown"] {
        let outside = OutsideFile::new(name);

        let opened = outside
            .core
            .files
            .open(&outside.id, outside.path.clone())
            .await;

        assert!(opened.is_ok(), "{name}");
    }
}

#[tokio::test]
async fn save_keeps_the_line_ends_and_the_mark_and_publishes_nothing() {
    let outside = OutsideFile::new("probe.md");
    let names = outside.names();
    let document = outside
        .core
        .files
        .open(&outside.id, outside.path.clone())
        .await
        .unwrap();
    let mut events = outside.core.events.subscribe();

    let edit = OutsideFile::edit(&document.text, "first", "new");
    let request = outside.save_request(document.version, vec![edit]);
    let outcome = outside.core.files.save(&outside.id, request).await.unwrap();

    assert!(matches!(outcome, SaveOutcome::Saved { .. }));
    assert_eq!(
        outside.bytes(),
        b"\xef\xbb\xbf# Beds\r\n\r\nnew line\r\nlast line\r\n"
    );
    assert_eq!(outside.names(), names);
    assert!(events.try_recv().is_err());
}

#[tokio::test]
async fn a_merge_conflict_makes_the_second_file_beside_it() {
    let outside = OutsideFile::new("probe.md");
    let base = "# Beds\n\nfirst line\nlast line\n";
    let theirs = b"\xef\xbb\xbf# Beds\r\n\r\ntheir line\r\nlast line\r\n";
    fs::write(outside.file(), theirs).unwrap();
    let mut events = outside.core.events.subscribe();

    let request = outside.merge_request(base, "# Beds\n\nmy line\nlast line\n");
    let outcome = outside
        .core
        .files
        .merge(&outside.id, request)
        .await
        .unwrap();

    let beside = RepoPath::new(&outcome.kept_beside.unwrap()).unwrap();
    assert_eq!(beside.parent(), outside.path.parent());
    assert!(beside.file_name().ends_with(".md"));
    assert_eq!(fs::read(beside.to_path(&outside.top)).unwrap(), theirs);
    assert_eq!(
        outside.bytes(),
        b"\xef\xbb\xbf# Beds\r\n\r\nmy line\r\nlast line\r\n"
    );
    // The folder `.git`, `docs`, the two files and the top folder itself.
    assert_eq!(outside.names().len(), 5);
    assert!(events.try_recv().is_err());
}

#[tokio::test]
async fn open_save_and_merge_refuse_a_file_that_is_not_markdown() {
    let outside = OutsideFile::new("notes.txt");
    let before = outside.entries();
    let files = &outside.core.files;
    let version = "any".to_string();

    let open = files.open(&outside.id, outside.path.clone()).await;
    let save = files
        .save(&outside.id, outside.save_request(version, vec![]))
        .await;
    let merge = files
        .merge(&outside.id, outside.merge_request("a", "b"))
        .await;

    for refused in [open.map(drop), save.map(drop), merge.map(drop)] {
        let message = refused.unwrap_err().to_string();
        assert_eq!(
            message,
            "Folium opens only Markdown files outside a notebook"
        );
    }
    assert_eq!(outside.entries(), before);
}

// A link with a Markdown name must not give another file of the folder.
#[cfg(unix)]
#[tokio::test]
async fn a_link_to_a_file_that_is_not_markdown_is_refused() {
    let outside = OutsideFile::new("probe.md");
    fs::write(outside.top.join("secret.txt"), "seed").unwrap();
    std::os::unix::fs::symlink(outside.top.join("secret.txt"), outside.top.join("link.md"))
        .unwrap();

    let opened = outside
        .core
        .files
        .open(&outside.id, RepoPath::new("link.md").unwrap())
        .await;

    assert!(opened.is_err());
}

// A link to a PDF or a picture asks for the program of the person.
#[tokio::test]
async fn open_with_gets_a_file_of_an_outside_place_and_no_program() {
    let outside = OutsideFile::new("probe.md");
    fs::write(outside.top.join("plan.pdf"), "seed").unwrap();
    fs::write(outside.top.join("run.bat"), "seed").unwrap();
    let files = &outside.core.files;
    let path = |name: &str| RepoPath::new(name).unwrap();

    let chosen = files.chosen_path(&outside.id, path("plan.pdf")).await;
    let program = files.chosen_path(&outside.id, path("run.bat")).await;
    let external = files.external_path(&outside.id, path("plan.pdf")).await;

    assert_eq!(
        fs::canonicalize(chosen.unwrap().unwrap()).unwrap(),
        fs::canonicalize(outside.top.join("plan.pdf")).unwrap()
    );
    assert_eq!(program.unwrap(), None);
    assert!(external.is_err());
}

#[tokio::test]
async fn other_actions_refuse_an_outside_place() {
    let outside = OutsideFile::new("probe.md");
    let before = outside.entries();
    let core = &outside.core;
    let files = &core.files;
    let id = outside.id.as_str();
    let path = || outside.path.clone();
    let folder = || Some(RepoPath::new("docs").unwrap());
    let other = RepoPath::new("docs/other.md").unwrap();
    let look = LookService::new_shared(core.repos.clone(), core.events.clone());
    let data = || STANDARD.encode("seed");

    let refused: Vec<(&str, bool)> = vec![
        (
            "create note",
            files.create(id, folder(), "Note".into()).await.is_err(),
        ),
        (
            "new idea",
            files.create_idea(id, "seed".into()).await.is_err(),
        ),
        (
            "create folder",
            files
                .create_folder(id, folder(), "Beds".into())
                .await
                .is_err(),
        ),
        (
            "add folder",
            files.add_folder(id, folder(), "Beds".into()).await.is_err(),
        ),
        (
            "add file",
            files
                .add_file(
                    id,
                    AddFileRequest {
                        folder: folder(),
                        within: Vec::new(),
                        name: "seed.txt".to_string(),
                        data_base64: data(),
                    },
                )
                .await
                .is_err(),
        ),
        (
            "add attachment",
            files
                .add_attachment(
                    id,
                    path(),
                    "seed.png".into(),
                    data(),
                    std::future::ready(None::<Arc<RepoIndex>>),
                )
                .await
                .is_err(),
        ),
        ("rename", files.rename(id, path(), other).await.is_err()),
        ("duplicate", files.duplicate(id, path()).await.is_err()),
        ("delete", files.delete(id, path()).await.is_err()),
        ("list tree", files.tree(id).await.is_err()),
        ("count notes", files.count_notes(id, None).await.is_err()),
        ("path on disk", files.absolute(id, path()).await.is_err()),
        (
            "versions",
            core.sync.note_versions(id, path(), 10).await.is_err(),
        ),
        ("history", core.sync.history(id).await.is_err()),
        ("look", look.get(id).await.is_err()),
        ("pin", look.set_pin(id, path(), true).await.is_err()),
        ("sync", core.sync.sync_now(id).await.is_err()),
    ];

    let done: Vec<&str> = refused
        .into_iter()
        .filter(|(_, refused)| !refused)
        .map(|(name, _)| name)
        .collect();
    assert_eq!(done, Vec::<&str>::new());
    assert_eq!(outside.entries(), before);
    core.shutdown.cancel();
    assert!(
        outside
            .dir
            .path()
            .join("data")
            .join("outside.json")
            .is_file()
    );
}
