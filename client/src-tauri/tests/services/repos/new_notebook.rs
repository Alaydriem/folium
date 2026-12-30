use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::request::AddRepo;
use common::structs::{Repo, RepoColor};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::SyncHostType;
use git2::ConfigLevel;
use tempfile::TempDir;

// The app of one device in a temporary folder, with no git config of this PC.
struct Device {
    dir: TempDir,
    app: SyncCore,
}

impl Device {
    async fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let none = dir.path().join("none");
        fs::create_dir_all(&none).unwrap();
        // Each test is its own process under nextest, so no other thread reads these.
        unsafe {
            git2::opts::set_search_path(ConfigLevel::Global, &none).unwrap();
            git2::opts::set_search_path(ConfigLevel::XDG, &none).unwrap();
            git2::opts::set_search_path(ConfigLevel::System, &none).unwrap();
            git2::opts::set_search_path(ConfigLevel::ProgramData, &none).unwrap();
        }
        let paths = AppPaths::new(dir.path().join("data"), dir.path().join("cache"));
        let app = SyncCore::new(
            paths,
            Arc::new(TokenStore::memory()),
            Arc::new(SyncHostType::None),
        );
        let mut settings = app.repos.app_settings().await.unwrap();
        settings.author_name = Some("Tester".to_string());
        settings.author_email = Some("tester@example.invalid".to_string());
        app.repos.set_app_settings(settings).await.unwrap();
        Self { dir, app }
    }

    // A folder with files that a person made, with no git.
    fn folder(&self, path: &str, files: &[(&str, &[u8])]) -> PathBuf {
        let folder = self.dir.path().join(path);
        fs::create_dir_all(&folder).unwrap();
        for (name, bytes) in files {
            fs::write(folder.join(name), bytes).unwrap();
        }
        folder
    }

    async fn open(&self, root: &Path, make: bool) -> Result<Repo, anyhow::Error> {
        let root = Self::text(root);
        let request = AddRepo::Open {
            root,
            sync: false,
            make,
        };
        self.app.repos.add(request).await
    }

    async fn make(&self, root: Option<&Path>, name: &str) -> Result<Repo, anyhow::Error> {
        let request = AddRepo::New {
            root: root.map(Self::text),
            name: Some(name.to_string()),
            dye: Some("Teal".to_string()),
            icon: Some("leaf".to_string()),
        };
        self.app.repos.add(request).await
    }

    fn text(path: &Path) -> String {
        path.to_string_lossy().into_owned()
    }

    fn names(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
}

#[tokio::test]
async fn a_new_notebook_has_its_name_icon_and_color() {
    let device = Device::new().await;

    let made = device.make(None, "Garden: 2027?").await.unwrap();

    let listed = device.app.repos.get(&made.id).await.unwrap();
    assert_eq!(listed.name, "Garden: 2027?");
    assert_eq!(listed.settings.dye.as_deref(), Some("Teal"));
    assert_eq!(listed.settings.icon.as_deref(), Some("leaf"));
    assert_eq!(listed.settings.color, RepoColor::Blue);
    assert_eq!(Path::new(&listed.root).file_name().unwrap(), "Garden 2027");
}

#[tokio::test]
async fn a_taken_folder_gets_a_number() {
    let device = Device::new().await;
    let parent = device.folder("parent", &[]);
    device.folder("parent/Garden", &[("a.md", b"kept\r\n")]);

    let place = device
        .app
        .repos
        .notebook_place("Garden", Some(&Device::text(&parent)))
        .await
        .unwrap();

    assert_eq!(Path::new(&place.root), parent.join("Garden 2"));
    assert_eq!(place.shown, "parent / Garden 2");
    assert_eq!(fs::read(parent.join("Garden/a.md")).unwrap(), b"kept\r\n");
    assert_eq!(Device::names(&parent), ["Garden"]);

    fs::remove_file(parent.join("Garden/a.md")).unwrap();
    let place = device
        .app
        .repos
        .notebook_place("Garden", Some(&Device::text(&parent)))
        .await
        .unwrap();
    assert_eq!(Path::new(&place.root), parent.join("Garden"));

    let usual = device.app.repos.notebook_place("Garden", None).await;
    assert_eq!(usual.unwrap().shown, "Documents / Garden");
}

#[tokio::test]
async fn the_folder_of_a_listed_notebook_is_not_offered_again() {
    let device = Device::new().await;
    let parent = device.folder("parent", &[]);
    let gone = parent.join("Garden");
    device.make(Some(&gone), "Garden").await.unwrap();
    fs::remove_dir_all(&gone).unwrap();
    let parent_text = Device::text(&parent);
    // These systems take both spellings for one folder.
    let name = match cfg!(any(windows, target_os = "macos")) {
        true => "garden",
        false => "Garden",
    };

    let place = device
        .app
        .repos
        .notebook_place(name, Some(&parent_text))
        .await;
    let place = place.unwrap();

    assert_eq!(Path::new(&place.root), parent.join(format!("{name} 2")));
    device
        .make(Some(Path::new(&place.root)), name)
        .await
        .unwrap();
}

#[tokio::test]
async fn a_folder_that_holds_a_listed_notebook_is_not_offered() {
    let device = Device::new().await;
    let parent = device.folder("parent", &[]);
    let inner = parent.join("Garden").join("Beds");
    device.make(Some(&inner), "Beds").await.unwrap();
    fs::remove_dir_all(parent.join("Garden")).unwrap();

    let parent_text = Device::text(&parent);
    let place = device
        .app
        .repos
        .notebook_place("Garden", Some(&parent_text))
        .await
        .unwrap();

    assert_eq!(Path::new(&place.root), parent.join("Garden 2"));
}

#[tokio::test]
async fn a_new_notebook_is_not_made_in_a_folder_with_files() {
    let device = Device::new().await;
    let root = device.folder("Shed", &[("a.md", b"kept\n")]);

    let refused = device.make(Some(&root), "Shed").await.unwrap_err();

    assert_eq!(
        refused.to_string(),
        "This folder has files already. Use Open a folder."
    );
    assert_eq!(Device::names(&root), ["a.md"]);
    assert_eq!(fs::read(root.join("a.md")).unwrap(), b"kept\n");
    assert_eq!(device.app.repos.list().await.unwrap(), []);
}

#[tokio::test]
async fn a_name_that_no_folder_can_have() {
    let device = Device::new().await;

    for (name, folder) in [("CON", "Notes"), ("...", "Notes"), (".git", "git")] {
        let place = device.app.repos.notebook_place(name, None).await.unwrap();
        assert_eq!(place.shown, format!("Documents / {folder}"), "{name}");
    }

    let refused = device.app.repos.notebook_place("   ", None).await;
    assert_eq!(refused.unwrap_err().to_string(), "A notebook needs a name.");
    let refused = device.make(None, "   ").await;
    assert_eq!(refused.unwrap_err().to_string(), "A notebook needs a name.");
    assert_eq!(device.app.repos.list().await.unwrap(), []);
}

#[tokio::test]
async fn a_folder_without_git_needs_a_yes() {
    let device = Device::new().await;
    let files: [(&str, &[u8]); 2] = [("a.md", b"one\r\n"), ("b.md", b"two\n")];
    let root = device.folder("Shed", &files);
    let look = device.app.repos.look_at_folder(&Device::text(&root)).await;
    assert!(!look.git && !look.remote && !look.inside);

    assert!(device.open(&root, false).await.is_err());
    assert_eq!(Device::names(&root), ["a.md", "b.md"]);

    let added = device.open(&root, true).await.unwrap();

    assert_eq!(device.app.repos.list().await.unwrap().len(), 1);
    device.app.sync.sync_now(&added.id).await.unwrap();
    assert_eq!(Device::names(&root), [".git", "a.md", "b.md"]);
    let git = git2::Repository::open(&root).unwrap();
    let tree = git.head().unwrap().peel_to_tree().unwrap();
    for (name, bytes) in files {
        assert_eq!(fs::read(root.join(name)).unwrap(), bytes);
        let entry = tree.get_name(name).unwrap();
        assert_eq!(git.find_blob(entry.id()).unwrap().content(), bytes);
    }
    assert!(device.app.repos.look_at_folder(&added.root).await.git);
}

#[tokio::test]
async fn a_folder_inside_a_git_folder_is_not_taken() {
    let device = Device::new().await;
    let outer = device.folder("outer", &[]);
    git2::Repository::init(&outer).unwrap();
    let root = device.folder("outer/notes/Shed", &[("a.md", b"a\n")]);

    let look = device.app.repos.look_at_folder(&Device::text(&root)).await;
    assert!(look.inside);
    assert!(!look.git);

    assert!(device.open(&root, true).await.is_err());
    assert_eq!(Device::names(&root), ["a.md"]);
    assert_eq!(device.app.repos.list().await.unwrap(), []);
}

#[tokio::test]
async fn a_new_notebook_is_not_made_inside_a_git_folder() {
    let device = Device::new().await;
    let outer = device.folder("outer", &[]);
    git2::Repository::init(&outer).unwrap();
    let root = outer.join("Shed");

    let refused = device.make(Some(&root), "Shed").await.unwrap_err();

    assert_eq!(
        refused.to_string(),
        "This folder is part of a larger git folder. Choose another place."
    );
    assert!(!root.exists());
    assert_eq!(Device::names(&outer), [".git"]);
    assert_eq!(device.app.repos.list().await.unwrap(), []);
}
