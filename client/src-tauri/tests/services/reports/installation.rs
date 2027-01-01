use std::fs;

use folium_lib::services::reports::Installation;
use tempfile::TempDir;
use uuid::Uuid;

// The data folder of one device.
struct Device {
    data: TempDir,
}

impl Device {
    fn new() -> Self {
        Self {
            data: tempfile::tempdir().unwrap(),
        }
    }

    // As after a new start of the app.
    fn installation(&self) -> Installation {
        Installation::new(self.data.path().to_path_buf())
    }

    fn put(&self, text: &str) {
        let folder = self.data.path().join("reports");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("installation.json"), text).unwrap();
    }

    fn is_random(id: &str) -> bool {
        Uuid::parse_str(id).is_ok_and(|id| id.get_version_num() == 4)
    }
}

#[test]
fn the_id_stays_over_a_restart() {
    let device = Device::new();

    let first = device.installation().id();

    assert!(Device::is_random(&first), "{first}");
    assert_eq!(device.installation().id(), first);
    assert_ne!(Device::new().installation().id(), first);
}

#[test]
fn a_new_id_replaces_the_old_one() {
    let device = Device::new();
    let installation = device.installation();
    let old = installation.id();

    let new = installation.renew().unwrap();

    assert!(Device::is_random(&new), "{new}");
    assert_ne!(new, old);
    assert_eq!(installation.id(), new);
    assert_eq!(device.installation().id(), new);
}

// Nothing in the file is sent unless it is an ID of the kind that Folium makes.
#[test]
fn a_damaged_file_gives_a_new_id() {
    for damaged in ["", "{ not json", "\"the garden of Robin\"", "{\"id\":7}"] {
        let device = Device::new();
        device.put(damaged);

        let id = device.installation().id();

        assert!(Device::is_random(&id), "{damaged}: {id}");
        assert_eq!(device.installation().id(), id, "{damaged}");
    }
}
