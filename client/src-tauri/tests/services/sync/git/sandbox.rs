use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use git2::ConfigLevel;
use tempfile::TempDir;

use super::device::Device;

// A temporary folder with its own git config, a bare remote and as many clones as a test needs.
// This PC's git config is not read: libgit2 and the git program both look only in here.
pub struct Sandbox {
    dir: TempDir,
}

impl Sandbox {
    pub fn new(autocrlf: bool) -> Self {
        let dir = tempfile::tempdir().expect("temp dir");
        let home = dir.path().join("home");
        let none = dir.path().join("none");
        fs::create_dir_all(&home).expect("home");
        fs::create_dir_all(&none).expect("none");
        fs::write(
            home.join(".gitconfig"),
            format!(
                "[user]\n\tname = Tester\n\temail = tester@example.invalid\n\
                 [core]\n\tautocrlf = {autocrlf}\n\tlongpaths = true\n\tquotePath = false\n\
                 [init]\n\tdefaultBranch = main\n"
            ),
        )
        .expect("config");
        // Each test is its own process under nextest, so no other thread reads these.
        unsafe {
            git2::opts::set_search_path(ConfigLevel::Global, &home).expect("global");
            git2::opts::set_search_path(ConfigLevel::XDG, &none).expect("xdg");
            git2::opts::set_search_path(ConfigLevel::System, &none).expect("system");
            git2::opts::set_search_path(ConfigLevel::ProgramData, &none).expect("programdata");
        }
        let sandbox = Self { dir };
        sandbox.git(sandbox.dir.path(), &["init", "--bare", "-q", "remote.git"]);
        sandbox
    }

    pub fn path(&self) -> &Path {
        self.dir.path()
    }

    pub fn remote(&self) -> PathBuf {
        self.dir.path().join("remote.git")
    }

    pub fn remote_url(&self) -> String {
        self.remote().to_string_lossy().replace('\\', "/")
    }

    // Puts the files in the remote with the git program, as an existing repo would have them.
    pub fn seed(&self, files: &[(&str, &[u8])]) {
        let seed = self.dir.path().join("seed");
        self.git(
            self.dir.path(),
            &["clone", "-q", &self.remote_url(), "seed"],
        );
        for (path, bytes) in files {
            let target = seed.join(path);
            fs::create_dir_all(target.parent().expect("parent")).expect("folders");
            fs::write(target, bytes).expect("seed file");
        }
        self.git(&seed, &["add", "-A"]);
        self.git(&seed, &["commit", "-q", "-m", "seed"]);
        self.git(&seed, &["push", "-q", "origin", "HEAD"]);
    }

    pub fn device(&self, name: &str) -> Device<'_> {
        Device::cloned(self, name)
    }

    // The git program only checks results.
    pub fn git(&self, folder: &Path, args: &[&str]) -> String {
        self.run(folder, args, &[])
    }

    // Commits everything in the folder at this second of the clock.
    pub fn commit_at(&self, folder: &Path, seconds: u64) {
        self.commit_with(folder, seconds, "a change");
    }

    pub fn commit_with(&self, folder: &Path, seconds: u64, message: &str) {
        let time = format!("{seconds} +0000");
        let dates = [
            ("GIT_AUTHOR_DATE", time.as_str()),
            ("GIT_COMMITTER_DATE", time.as_str()),
        ];
        self.run(folder, &["add", "-A"], &[]);
        self.run(folder, &["commit", "-qm", message], &dates);
    }

    fn run(&self, folder: &Path, args: &[&str], variables: &[(&str, &str)]) -> String {
        let home = self.dir.path().join("home");
        let output = Command::new("git")
            .current_dir(folder)
            .args(args)
            .env("HOME", &home)
            .env("XDG_CONFIG_HOME", self.dir.path().join("none"))
            .env("GIT_CONFIG_GLOBAL", home.join(".gitconfig"))
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_TERMINAL_PROMPT", "0")
            .envs(variables.iter().copied())
            .output()
            .expect("git");
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).into_owned()
    }
}
