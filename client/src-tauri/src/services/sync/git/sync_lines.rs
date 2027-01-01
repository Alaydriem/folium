use std::collections::HashMap;

use git2::{Oid, Repository};

use super::line_count::LineCount;

// The changed lines of the notes in a list of syncs, newest first. The old text of one sync is
// most often the new text of an older one, so it is kept until that one takes it.
pub(crate) struct SyncLines<'r> {
    repo: &'r Repository,
    kept: HashMap<Oid, Vec<u8>>,
}

impl<'r> SyncLines<'r> {
    // A larger text is not counted, so that a long list reads no large file.
    const LARGEST: usize = 1024 * 1024;

    pub fn new(repo: &'r Repository) -> Self {
        Self {
            repo,
            kept: HashMap::new(),
        }
    }

    // None when a side is too large or is not on this device.
    pub fn between(&mut self, old: Oid, new: Oid) -> Option<u32> {
        // A rename that left the text alone needs no read.
        if old == new {
            return Some(0);
        }
        if !self.small(old) || !self.small(new) {
            return None;
        }
        let new_text = self.take(new)?;
        let old_text = self.take(old)?;
        let lines = LineCount::between(&old_text, &new_text);
        self.kept.insert(old, old_text);
        Some(lines)
    }

    // The size is in the header of the object, so a large one is never read.
    fn small(&self, id: Oid) -> bool {
        self.kept.contains_key(&id)
            || self
                .repo
                .odb()
                .and_then(|odb| odb.read_header(id))
                .is_ok_and(|(size, _)| size <= Self::LARGEST)
    }

    fn take(&mut self, id: Oid) -> Option<Vec<u8>> {
        self.kept.remove(&id).or_else(|| {
            let blob = self.repo.find_blob(id).ok()?;
            Some(blob.content().to_vec())
        })
    }
}
