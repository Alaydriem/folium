use std::fs;
use std::path::{Path, PathBuf};

use super::BoxKind;

// One report that waits in the box.
pub struct WaitingReport {
    kind: BoxKind,
    file: PathBuf,
}

impl WaitingReport {
    pub(crate) fn new(kind: BoxKind, file: PathBuf) -> Self {
        Self { kind, file }
    }

    pub fn kind(&self) -> BoxKind {
        self.kind
    }

    pub fn file(&self) -> &Path {
        &self.file
    }

    pub fn bytes(&self) -> Result<Vec<u8>, anyhow::Error> {
        Ok(fs::read(&self.file)?)
    }
}
