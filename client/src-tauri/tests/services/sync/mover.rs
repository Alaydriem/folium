use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::OnceLock;

use folium_lib::services::sync::SyncStep;

// The other device of the refused push test: its folder and its git home.
pub static OTHER: OnceLock<(PathBuf, PathBuf)> = OnceLock::new();

pub struct Mover;

impl Mover {
    // Moves the remote after each merge, so each push is refused.
    pub fn move_remote(step: SyncStep) {
        let Some((root, home)) = OTHER.get() else {
            return;
        };
        if step != SyncStep::Merged {
            return;
        }
        let name = format!("{}.md", uuid::Uuid::new_v4());
        fs::write(root.join(&name), "x\n").unwrap();
        for args in [
            vec!["pull", "-q"],
            vec!["add", "-A"],
            vec!["commit", "-q", "-m", "other"],
            vec!["push", "-q"],
        ] {
            let done = Command::new("git")
                .current_dir(root)
                .args(&args)
                .env("HOME", home)
                .env("GIT_CONFIG_GLOBAL", home.join(".gitconfig"))
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .status()
                .expect("git");
            assert!(done.success(), "{args:?}");
        }
    }
}
