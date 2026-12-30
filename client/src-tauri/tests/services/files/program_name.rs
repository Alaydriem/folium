use std::fs;

use common::structs::RepoPath;
use folium_lib::services::files::ProgramName;

use super::fixture::Fixture;

const PROGRAMS: [&str; 29] = [
    "exe",
    "com",
    "scr",
    "pif",
    "cpl",
    "msi",
    "lnk",
    "url",
    "hta",
    "bat",
    "cmd",
    "vbs",
    "vbe",
    "jse",
    "wsf",
    "wsh",
    "jar",
    "msc",
    "reg",
    "msix",
    "appx",
    "appref-ms",
    "application",
    "scf",
    "inf",
    "msixbundle",
    "appxbundle",
    "appinstaller",
    "msp",
];

#[test]
fn a_program_or_a_shortcut_is_known_by_the_end_of_its_name() {
    for extension in PROGRAMS {
        let upper = extension.to_uppercase();
        for name in [
            format!("tool.{extension}"),
            format!("Tool.{upper}"),
            format!("tool.{extension}."),
            format!("tool.{extension} "),
            format!("tool.{extension}. ."),
            format!("notes.md.{extension}"),
            format!(".{extension}"),
        ] {
            assert!(ProgramName::is_one(&name), "{name:?}");
        }
    }
    for name in [
        "Beans.md",
        "bed.html",
        "soil.json",
        "shed.nbt",
        "exe",
        "plan.exe.txt",
        "seeds.command",
        // Code samples that a person opens in an editor.
        "water.js",
        "water.ps1",
    ] {
        assert!(!ProgramName::is_one(name), "{name:?}");
    }
}

#[tokio::test]
async fn a_note_a_page_and_other_files_can_be_opened_with_a_program() {
    let fixture = Fixture::new();
    for name in ["Beans.md", "Garden/bed.html", "soil.json", "shed.nbt"] {
        fixture.write(name, b"x");
        let path = fixture
            .files
            .chosen_path(Fixture::REPO, Fixture::path(name))
            .await;
        assert_eq!(path.unwrap(), Some(fixture.on_disk(name)), "{name}");
    }
}

#[tokio::test]
async fn a_program_is_refused_apart_from_a_failure() {
    let fixture = Fixture::new();
    let mut names = Vec::new();
    for extension in PROGRAMS {
        let upper = extension.to_uppercase();
        fixture.write(&format!("tool.{extension}"), b"x");
        fixture.write(&format!("Shout.{upper}"), b"x");
        names.push(format!("tool.{extension}"));
        names.push(format!("Shout.{upper}"));
        // Windows reads these as the file without the dot or space.
        names.push(format!("tool.{extension}."));
        names.push(format!("tool.{extension} "));
    }

    for name in names {
        // Where the path itself is refused, nothing reaches the service.
        let Ok(path) = RepoPath::new(&name) else {
            continue;
        };
        let chosen = fixture.files.chosen_path(Fixture::REPO, path).await;
        // Never a path to give away. A name that is no file here is an error.
        assert!(!matches!(chosen, Ok(Some(_))), "{name:?}");
        if !name.ends_with(['.', ' ']) {
            assert_eq!(chosen.unwrap(), None, "{name:?}");
        }
    }
}

#[tokio::test]
async fn a_folder_and_a_file_that_is_not_there_are_errors() {
    let fixture = Fixture::new();
    fs::create_dir(fixture.root.join("Garden")).unwrap();

    for name in ["Garden", "gone.md"] {
        let chosen = fixture
            .files
            .chosen_path(Fixture::REPO, Fixture::path(name))
            .await;
        assert!(chosen.is_err(), "{name}");
    }
}

#[tokio::test]
async fn a_path_that_leaves_the_notebook_is_refused() {
    let fixture = Fixture::new();
    let outside = fixture.dir.path().join("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("plan.md"), b"x").unwrap();
    fs::write(fixture.dir.path().join("plan.md"), b"x").unwrap();
    let door = fixture.root.join("door");
    // A junction needs no right that a link needs.
    #[cfg(windows)]
    assert!(
        std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&door)
            .arg(&outside)
            .output()
            .unwrap()
            .status
            .success()
    );
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, &door).unwrap();

    assert!(RepoPath::new("../plan.md").is_err());
    let chosen = fixture
        .files
        .chosen_path(Fixture::REPO, Fixture::path("door/plan.md"))
        .await;
    assert!(chosen.is_err());
}
