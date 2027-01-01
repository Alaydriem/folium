use std::fs;
use std::path::Path;
use std::sync::Arc;

use common::response::ArtifactAccess;
use common::structs::AppSettings;
use folium_lib::services::artifacts::{ArtifactProtocol, ArtifactStorage};
use tauri::http::{Request, Response};

use crate::services::files::fixture::Fixture;
use crate::services::outside::soil_logger::SoilLogger;

// The pages of an outside repo, and the protocol that serves them.
struct Pages {
    soil: SoilLogger,
    protocol: Arc<ArtifactProtocol>,
}

impl Pages {
    const PAGE: &'static str = "docs/page.html";

    fn new() -> Self {
        let soil = SoilLogger::new(&[
            (Self::PAGE, "<h1>beds</h1>"),
            ("docs/app.js", "1"),
            ("docs/dot.png", "png"),
            ("secret.js", "1"),
        ]);
        SoilLogger::put(soil.base.dir.path(), "above.png", "png");
        let protocol = ArtifactProtocol::new_shared(soil.base.repos.clone());
        Self { soil, protocol }
    }

    fn access(&self) -> ArtifactAccess {
        let page = SoilLogger::path(Self::PAGE);
        self.protocol.access(&self.soil.id, &page).unwrap()
    }

    async fn trust(&self, folder: &Path) {
        let settings = AppSettings {
            trusted_folders: vec![folder.to_string_lossy().into_owned()],
            ..AppSettings::default()
        };
        let repos = &self.soil.base.repos;
        repos.set_app_settings(settings).await.unwrap();
    }

    async fn get(&self, url: String) -> Response<Vec<u8>> {
        let path = url.split_once("localhost").unwrap().1.to_string();
        let protocol = self.protocol.clone();
        tokio::task::spawn_blocking(move || {
            let request = Request::builder()
                .uri(format!("artifact://localhost{path}"))
                .body(Vec::new())
                .unwrap();
            protocol.serve(&request)
        })
        .await
        .unwrap()
    }
}

#[tokio::test]
async fn an_outside_page_asks_unless_its_folder_is_trusted() {
    let pages = Pages::new();
    assert!(pages.access().ask);

    let elsewhere = pages.soil.base.dir.path().join("elsewhere");
    pages.trust(&elsewhere).await;
    assert!(pages.access().ask);

    pages.trust(&pages.soil.top).await;
    assert!(!pages.access().ask);
}

#[tokio::test]
async fn a_page_of_a_notebook_does_not_ask() {
    let pages = Pages::new();
    pages.soil.base.write("art/page.html", b"<h1>page</h1>");
    let page = Fixture::path("art/page.html");

    let access = pages.protocol.access(Fixture::REPO, &page).unwrap();

    assert!(!access.ask);
}

#[tokio::test]
async fn serves_the_outside_page_and_the_files_beside_it_and_nothing_above() {
    let pages = Pages::new();
    let url = pages.access().url;
    let folder = url[..url.rfind('/').unwrap() + 1].to_string();

    for (name, status) in [
        ("page.html", 200),
        ("app.js", 200),
        ("dot.png", 200),
        ("../secret.js", 404),
        ("%2e%2e%2fsecret.js", 404),
        ("..%2f..%2fabove.png", 404),
        ("%2e%2e/%2e%2e/above.png", 404),
    ] {
        let answer = pages.get(format!("{folder}{name}")).await;
        assert_eq!(answer.status().as_u16(), status, "{name}");
    }

    let picture = SoilLogger::path("docs/dot.png");
    let picture = pages.protocol.file_url(&pages.soil.id, &picture).unwrap();
    assert_eq!(pages.get(picture).await.body(), b"png");

    // A page at the top folder could name every folder of it.
    let top = &pages.soil.top;
    SoilLogger::put(top, "index.html", "<h1>top</h1>");
    // `RepoPath`, which `put` takes, has no such name.
    fs::write(top.join(".git").join("config.js"), "1").unwrap();
    SoilLogger::put(top, ".local/keys.js", "1");
    let index = SoilLogger::path("index.html");
    let url = pages.protocol.page_url(&pages.soil.id, &index).unwrap();
    let folder = url[..url.rfind('/').unwrap() + 1].to_string();
    #[allow(unused_mut)]
    let mut rows = vec![
        ("index.html", 200),
        (".git/config.js", 404),
        ("%2egit/config.js", 404),
        (".local/keys.js", 404),
    ];
    #[cfg(windows)]
    {
        let above = pages.soil.base.dir.path().join("elsewhere");
        SoilLogger::put(&above, "far.js", "1");
        SoilLogger::junction(&top.join("door"), &above);
        SoilLogger::junction(&top.join("hole"), &top.join(".local"));
        rows.extend([("door/far.js", 404), ("hole/keys.js", 404)]);
    }
    for (name, status) in rows {
        let answer = pages.get(format!("{folder}{name}")).await;
        assert_eq!(answer.status().as_u16(), status, "{name}");
    }
    #[cfg(windows)]
    for link in ["door", "hole"] {
        fs::remove_dir(top.join(link)).unwrap();
    }
}

#[tokio::test]
async fn an_outside_picture_comes_from_a_hidden_folder_but_not_from_one_of_git_or_folium() {
    let pages = Pages::new();
    let top = &pages.soil.top;
    for path in [
        ".local/seed.png",
        "docs/.attachments/README/bed.png",
        "docs/.drafts/bed.png",
        ".folium/bed.png",
    ] {
        SoilLogger::put(top, path, "png");
    }
    // `RepoPath`, which `put` takes, has no such name.
    fs::write(top.join(".git").join("bed.png"), "png").unwrap();
    #[allow(unused_mut)]
    let mut rows = vec![
        (".local/seed.png", 200),
        ("docs/.attachments/README/bed.png", 200),
        ("docs/.drafts/bed.png", 200),
        (".folium/bed.png", 404),
    ];
    #[cfg(windows)]
    {
        let above = pages.soil.base.dir.path().join("elsewhere");
        SoilLogger::put(&above, "bed.png", "png");
        SoilLogger::junction(&top.join(".local/git"), &top.join(".git"));
        SoilLogger::junction(&top.join(".local/folium"), &top.join(".folium"));
        SoilLogger::junction(&top.join(".local/out"), &above);
        rows.extend([
            (".local/git/bed.png", 404),
            (".local/folium/bed.png", 404),
            (".local/out/bed.png", 404),
        ]);
    }

    for (path, status) in rows {
        let path = SoilLogger::path(path);
        let file = pages.protocol.file_url(&pages.soil.id, &path).unwrap();
        // The copy is a page of Folium around the picture, which it asks for by its name.
        let copy = pages.protocol.copy_url(&pages.soil.id, &path).unwrap();
        let copy = copy.replace("folium-copy.html", path.file_name());
        for url in [file, copy] {
            let answer = pages.get(url).await;
            assert_eq!(answer.status().as_u16(), status, "{}", path.as_str());
        }
    }
    #[cfg(windows)]
    for link in [".local/git", ".local/folium", ".local/out"] {
        fs::remove_dir(top.join(link)).unwrap();
    }
}

#[tokio::test]
async fn an_outside_page_that_is_not_there_gives_no_address() {
    let pages = Pages::new();
    let page = SoilLogger::path("docs/gone.html");

    assert!(pages.protocol.access(&pages.soil.id, &page).is_err());
}

// The files need not be there: nothing is written in the home folder or on a drive.
#[tokio::test]
async fn no_page_loads_when_the_top_folder_is_the_home_folder_or_a_drive() {
    let pages = Pages::new();
    let home = std::env::home_dir().unwrap();
    let drive = home.ancestors().last().unwrap().to_path_buf();

    for folder in [home.clone(), drive] {
        let note = folder.join("folium-made-up-note.md");
        let (id, _) = pages.soil.base.repos.outside().place_of(&note).unwrap();
        let page = SoilLogger::path("folium-made-up-page.html");

        let refused = pages.protocol.access(&id, &page).unwrap_err().to_string();

        assert_eq!(
            refused,
            "A page cannot load from the home folder or a whole drive"
        );
        assert!(pages.protocol.page_url(&id, &page).is_err());
        let picture = SoilLogger::path("folium-made-up.png");
        assert!(pages.protocol.file_url(&id, &picture).is_ok());
    }
}

#[tokio::test]
async fn the_storage_of_an_outside_page_is_empty_and_keeps_nothing() {
    let pages = Pages::new();
    let data = pages.soil.base.dir.path().join("storage");
    let storage = ArtifactStorage::new_shared(data.clone(), ArtifactStorage::DELAY);
    let id = pages.soil.id.as_str();
    let page = SoilLogger::path(Pages::PAGE);
    let value = Some("three".to_string());

    storage.set(id, &page, "beds".to_string(), value).unwrap();
    assert_eq!(storage.get(id, &page, "beds").unwrap(), None);
    assert!(storage.all(id, &page).unwrap().is_empty());
    storage.set(id, &page, "beds".to_string(), None).unwrap();
    storage.clear(id, &page).unwrap();
    storage.flush();

    assert!(!data.exists() || fs::read_dir(&data).unwrap().next().is_none());
}

#[tokio::test]
async fn a_page_beside_a_file_in_a_dot_folder_asks_and_is_served() {
    let pages = Pages::new();
    let top = &pages.soil.top;
    SoilLogger::put(top, ".claude/plans/water.md", "water");
    SoilLogger::put(top, ".claude/plans/rain.html", "<p>rain</p>");
    let file = top.join(".claude").join("plans").join("water.md");
    let (id, _) = pages.soil.base.repos.outside().place_of(&file).unwrap();
    let page = SoilLogger::path("plans/rain.html");

    let access = pages.protocol.access(&id, &page).unwrap();

    assert!(access.ask);
    assert_eq!(pages.get(access.url).await.status().as_u16(), 200);
}
