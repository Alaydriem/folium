use std::fs;
use std::path::PathBuf;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::{Credentials, MergeReport, PushResult, PushWatch, ScanResult};
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::sandbox::Sandbox;

pub struct Device<'a> {
    sandbox: &'a Sandbox,
    pub name: String,
    pub root: PathBuf,
    pub backend: SyncBackendType,
}

impl<'a> Device<'a> {
    pub fn cloned(sandbox: &'a Sandbox, name: &str) -> Self {
        let root = sandbox.path().join(name);
        let backend =
            SyncBackendType::clone_to(&sandbox.remote_url(), &root, Credentials::default())
                .expect("clone");
        Self {
            sandbox,
            name: name.to_string(),
            root,
            backend,
        }
    }

    // The same folder, as after a restart of the app.
    pub fn reopen(&mut self) {
        self.backend = SyncBackendType::open(&self.root).expect("open");
    }

    pub fn write(&self, path: &str, bytes: impl AsRef<[u8]>) {
        let target = self.root.join(path);
        fs::create_dir_all(target.parent().expect("parent")).expect("folders");
        fs::write(target, bytes).expect("write");
    }

    pub fn read(&self, path: &str) -> Vec<u8> {
        fs::read(self.root.join(path)).unwrap_or_else(|e| panic!("{path}: {e}"))
    }

    pub fn text(&self, path: &str) -> String {
        String::from_utf8(self.read(path)).expect("utf8")
    }

    pub fn exists(&self, path: &str) -> bool {
        self.root.join(path).exists()
    }

    pub fn remove(&self, path: &str) {
        fs::remove_file(self.root.join(path)).expect("remove");
    }

    pub fn path(path: &str) -> RepoPath {
        RepoPath::new(path).expect("repo path")
    }

    pub fn scan(&mut self) -> ScanResult {
        self.backend.scan().expect("scan")
    }

    pub fn commit(&mut self) -> Option<String> {
        self.commit_outside(&[])
    }

    // As after another program changed these files.
    pub fn commit_outside(&mut self, outside: &[&str]) -> Option<String> {
        let outside: Vec<String> = outside.iter().map(ToString::to_string).collect();
        self.backend.scan().expect("scan");
        self.backend
            .commit("Update {files} from {device}", &self.name, &outside)
            .expect("commit")
    }

    pub fn merge(&mut self) -> MergeReport {
        self.backend.fetch().expect("fetch");
        self.try_merge().expect("merge")
    }

    pub fn push(&mut self) -> PushResult {
        self.try_push().expect("push")
    }

    // Merges what `incoming` reads now.
    pub fn try_merge(&mut self) -> Result<MergeReport, SyncError> {
        match self.backend.incoming()?.tip {
            Some(tip) => self.backend.merge(&self.name, &tip),
            // The remote has nothing yet.
            None => Ok(MergeReport::default()),
        }
    }

    // Pushes what `outgoing` reads now.
    pub fn try_push(&mut self) -> Result<PushResult, SyncError> {
        let tip = self.backend.outgoing()?.tip.expect("a commit");
        self.backend.push(&tip, &PushWatch::silent())
    }

    // One whole sync, without the safety question.
    pub fn sync(&mut self) -> MergeReport {
        self.commit();
        let report = self.merge();
        assert!(report.blocked.is_empty(), "blocked: {:?}", report.blocked);
        self.push();
        report
    }

    pub fn git(&self, args: &[&str]) -> String {
        self.sandbox.git(&self.root, args)
    }

    pub fn status(&self) -> String {
        self.git(&["status", "--porcelain", "--untracked-files=all"])
    }

    // Names of the files in one folder of the work tree, sorted.
    pub fn files(&self, folder: &str) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(self.root.join(folder))
            .expect("folder")
            .map(|e| e.expect("entry"))
            .filter(|e| e.path().is_file())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
}
