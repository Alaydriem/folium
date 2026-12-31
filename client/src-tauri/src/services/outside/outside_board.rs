use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use common::structs::RepoPath;
use tauri_plugin_curia::curia;
use uuid::Uuid;

use super::{OutsidePlace, TopFolder};
use crate::services::files::AtomicFile;
use crate::services::repos::RootPlace;

// The outside places that Folium knows, so that an open tab finds its folder again after a restart.
// The list is in the data folder of Folium, never in a folder of the person.
pub struct OutsideBoard {
    data_dir: PathBuf,
    home: Option<PathBuf>,
    // Held from the read of the list to its write.
    changes: parking_lot::Mutex<()>,
}

impl OutsideBoard {
    const PREFIX: &'static str = "outside:";
    const LIST: &'static str = "outside.json";
    const MOST: usize = 2000;

    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            home: std::env::home_dir(),
            changes: parking_lot::Mutex::default(),
        }
    }

    pub fn is_outside(id: &str) -> bool {
        id.starts_with(Self::PREFIX)
    }

    // The id of the place of a file, and the path of the file below its top folder.
    pub fn place_of(&self, file: &Path) -> Result<(String, RepoPath), anyhow::Error> {
        let top_of = |file: &Path| {
            TopFolder::of(file, self.home.as_deref())
                .ok_or_else(|| anyhow::anyhow!("the file needs a full path"))
        };
        let mut file = file.to_path_buf();
        let mut top = top_of(&file)?;
        // A link or a junction on the way can lead out of the top folder, and then nothing could
        // open the file.
        if let Ok(real) = fs::canonicalize(&file)
            && !real.starts_with(RootPlace::real(&top))
        {
            file = Self::plain(real);
            top = top_of(&file)?;
        }
        let path = Self::below(&top, &file)?;
        Ok((self.id_of(top)?, path))
    }

    // The top folder of a place, None for an id that is not known. Asking counts as a use of the
    // place.
    pub fn top(&self, id: &str) -> Result<Option<PathBuf>, anyhow::Error> {
        let _changes = self.changes.lock();
        let mut places = self.stored()?;
        let Some(at) = places.iter().position(|place| place.id == id) else {
            return Ok(None);
        };
        let top = places[at].top.clone();
        if at + 1 < places.len() {
            let place = places.remove(at);
            places.push(place);
            if self.store(&places).is_err() {
                curia::warn!("the list of outside places was not written");
            }
        }
        Ok(Some(top))
    }

    // The id of the place with this top folder, which is made when there is none.
    fn id_of(&self, top: PathBuf) -> Result<String, anyhow::Error> {
        let mut real = None;
        // The stored places that were looked at on the disk.
        let mut others = HashSet::new();
        let mut same = None;
        loop {
            let unseen: Vec<OutsidePlace> = {
                let _changes = self.changes.lock();
                let mut places = self.stored()?;
                let at = places
                    .iter()
                    .position(|place| place.top.as_os_str() == top.as_os_str())
                    .or_else(|| {
                        places
                            .iter()
                            .position(|place| Some(&place.id) == same.as_ref())
                    });
                let unseen: Vec<OutsidePlace> = places
                    .iter()
                    .filter(|place| !others.contains(&place.id))
                    .cloned()
                    .collect();
                if at.is_some() || unseen.is_empty() {
                    let place = match at {
                        Some(at) => places.remove(at),
                        None => OutsidePlace {
                            id: format!("{}{}", Self::PREFIX, Uuid::new_v4()),
                            top,
                        },
                    };
                    let id = place.id.clone();
                    places.push(place);
                    self.store(&places)?;
                    return Ok(id);
                }
                unseen
            };
            // With the list free: a folder on a network that is away takes long to answer. The
            // loop then looks at what another call added meanwhile.
            let real = real.get_or_insert_with(|| RootPlace::real(&top));
            for place in unseen {
                if RootPlace::real(&place.top) == *real {
                    same = Some(place.id);
                    break;
                }
                others.insert(place.id);
            }
        }
    }

    // The home folder, a folder that holds it, or a whole drive.
    pub fn is_wide(&self, top: &Path) -> bool {
        TopFolder::is_too_wide(top, self.home.as_deref())
    }

    // Without the long form that `canonicalize` gives on Windows.
    pub(super) fn plain(real: PathBuf) -> PathBuf {
        let Some(text) = real.to_str() else {
            return real;
        };
        if let Some(share) = text.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{share}"));
        }
        match text.strip_prefix(r"\\?\") {
            // Another form, such as a volume with no letter, stays.
            Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
            _ => real,
        }
    }

    fn below(top: &Path, file: &Path) -> Result<RepoPath, anyhow::Error> {
        let parts = file
            .strip_prefix(top)?
            .components()
            // A `..` stays as text, which `RepoPath` refuses.
            .map(|part| part.as_os_str().to_str())
            .collect::<Option<Vec<_>>>()
            .ok_or_else(|| anyhow::anyhow!("the name of the file is not text"))?;
        Ok(RepoPath::new(&parts.join("/"))?)
    }

    // The place used longest ago is first.
    fn stored(&self) -> Result<Vec<OutsidePlace>, anyhow::Error> {
        match fs::read(self.data_dir.join(Self::LIST)) {
            // The list is made again by use, so a damaged one must not stop every outside file.
            Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_else(|_| {
                curia::warn!("the list of outside places was damaged");
                Vec::new()
            })),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e.into()),
        }
    }

    fn store(&self, places: &[OutsidePlace]) -> Result<(), anyhow::Error> {
        let kept = &places[places.len().saturating_sub(Self::MOST)..];
        fs::create_dir_all(&self.data_dir)?;
        AtomicFile::write(
            &self.data_dir.join(Self::LIST),
            &serde_json::to_vec_pretty(kept)?,
        )
    }
}
