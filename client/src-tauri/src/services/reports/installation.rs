use std::fs;
use std::path::PathBuf;

use parking_lot::Mutex;
use tauri_plugin_curia::curia;
use uuid::Uuid;

use crate::services::files::AtomicFile;

// The random ID that the reports of this device carry. It is tied to nothing else.
pub struct Installation {
    file: PathBuf,
    // The ID of this run, once it was read or made. The lock lets only one be made.
    id: Mutex<Option<String>>,
}

impl Installation {
    const FOLDER: &'static str = "reports";
    const FILE: &'static str = "installation.json";

    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            file: data_dir.join(Self::FOLDER).join(Self::FILE),
            id: Mutex::new(None),
        }
    }

    // Made on the first read. One that cannot be saved still holds until the app ends.
    pub fn id(&self) -> String {
        let mut held = self.id.lock();
        held.get_or_insert_with(|| {
            self.saved().unwrap_or_else(|| {
                let id = Self::make();
                if self.save(&id).is_err() {
                    curia::warn!("the installation ID could not be saved");
                }
                id
            })
        })
        .clone()
    }

    // The ID that was read or made before, without waiting. None while another holds it.
    pub fn try_id(&self) -> Option<String> {
        self.id.try_lock()?.clone()
    }

    // The old ID stays when the new one cannot be saved.
    pub fn renew(&self) -> Result<String, anyhow::Error> {
        let mut held = self.id.lock();
        let id = Self::make();
        self.save(&id)?;
        *held = Some(id.clone());
        Ok(id)
    }

    fn make() -> String {
        Uuid::new_v4().to_string()
    }

    // Only an ID in the form that is made here, so no other text of the file goes into a report.
    fn saved(&self) -> Option<String> {
        let id: String = serde_json::from_slice(&fs::read(&self.file).ok()?).ok()?;
        let read = Uuid::parse_str(&id).ok()?;
        (read.get_version_num() == 4 && read.to_string() == id).then_some(id)
    }

    fn save(&self, id: &str) -> Result<(), anyhow::Error> {
        if let Some(folder) = self.file.parent() {
            fs::create_dir_all(folder)?;
        }
        AtomicFile::write(&self.file, &serde_json::to_vec(id)?)
    }
}
