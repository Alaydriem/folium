use std::collections::HashMap;

use parking_lot::{Mutex, MutexGuard};

use super::Snapshot;

// One snapshot for each watched repo.
#[derive(Debug, Default)]
pub struct DiskState {
    snapshots: Mutex<HashMap<String, Snapshot>>,
}

impl DiskState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn lock(&self) -> MutexGuard<'_, HashMap<String, Snapshot>> {
        self.snapshots.lock()
    }
}
