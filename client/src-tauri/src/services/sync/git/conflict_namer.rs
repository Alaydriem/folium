use std::collections::HashSet;

use chrono::{DateTime, Local};

use super::workdir::Workdir;

// Windows allows 255 UTF-16 units in one name; this leaves room for the device and the time.
const STEM_UNITS: usize = 160;
const DEVICE_CHARS: usize = 40;

// Names for the second version of a file, which goes beside the first.
pub(crate) struct ConflictNamer;

impl ConflictNamer {
    // `taken` holds the name keys of every file the result will have. The new name is added.
    pub fn name(
        workdir: &Workdir<'_>,
        taken: &mut HashSet<String>,
        path: &str,
        device: &str,
        seconds: i64,
    ) -> String {
        Self::name_for(workdir, taken, path, (device, seconds), None)
    }

    // As `name`, but a file that already holds `bytes` under such a name counts as free, so a
    // retry does not make a second copy.
    pub fn name_for(
        workdir: &Workdir<'_>,
        taken: &mut HashSet<String>,
        path: &str,
        (device, seconds): (&str, i64),
        bytes: Option<&[u8]>,
    ) -> String {
        let (folder, file) = match path.rsplit_once('/') {
            Some((folder, file)) => (format!("{folder}/"), file),
            None => (String::new(), path),
        };
        let (stem, extension) = match file.rfind('.') {
            Some(dot) if dot > 0 => file.split_at(dot),
            _ => (file, ""),
        };
        let mut units = 0;
        let stem: String = stem
            .chars()
            .take_while(|c| {
                units += c.len_utf16();
                units <= STEM_UNITS
            })
            .collect();
        let time = DateTime::from_timestamp(seconds, 0)
            .unwrap_or_default()
            .with_timezone(&Local)
            .format("%Y-%m-%d %H.%M");
        let label = format!("from {}, {time}", Self::safe_device(device));
        let mut number = 1;
        loop {
            let again = if number > 1 {
                format!(" {number}")
            } else {
                String::new()
            };
            let candidate = format!("{folder}{stem} ({label}){again}{extension}");
            let same = |bytes: &[u8]| matches!(workdir.read(&candidate), Ok(Some(there)) if there == bytes);
            if (!workdir.exists(&candidate) || bytes.is_some_and(same))
                && taken.insert(Workdir::name_key(&candidate))
            {
                return candidate;
            }
            number += 1;
        }
    }

    // A device name comes from a commit message, so it may hold anything.
    fn safe_device(device: &str) -> String {
        let name: String = device
            .chars()
            .filter(|c| !c.is_control() && !"\\/:*?\"<>|".contains(*c))
            .take(DEVICE_CHARS)
            .collect();
        let name = name.trim_matches([' ', '.']);
        if name.is_empty() {
            "other device".to_string()
        } else {
            name.to_string()
        }
    }
}
