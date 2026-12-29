use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::Connection;

// The people, their devices and the open codes. Keys and codes are held as hashes.
pub struct Store {
    connection: Mutex<Connection>,
}

impl Store {
    const FILE: &str = "folium-server.db";
    const SCHEMA: &str = "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA temp_store = MEMORY;
        CREATE TABLE IF NOT EXISTS people (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS devices (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            person INTEGER NOT NULL REFERENCES people (id) ON DELETE CASCADE,
            key_hash BLOB NOT NULL UNIQUE
        );
        CREATE TABLE IF NOT EXISTS codes (
            hash BLOB PRIMARY KEY,
            person INTEGER NOT NULL REFERENCES people (id) ON DELETE CASCADE,
            expires INTEGER NOT NULL,
            -- The device that made a device code. Gone with it.
            device INTEGER REFERENCES devices (id) ON DELETE CASCADE
        );
    ";

    pub fn new(folder: &Path) -> Result<Self, anyhow::Error> {
        std::fs::create_dir_all(folder)?;
        let connection = Connection::open(folder.join(Self::FILE))?;
        // The commands of the host write to the same file while the server runs.
        connection.busy_timeout(Duration::from_secs(5))?;
        connection.execute_batch(Self::SCHEMA)?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    pub fn with<T>(
        &self,
        work: impl FnOnce(&mut Connection) -> rusqlite::Result<T>,
    ) -> rusqlite::Result<T> {
        work(
            &mut self
                .connection
                .lock()
                .unwrap_or_else(PoisonError::into_inner),
        )
    }

    pub fn seconds(time: SystemTime) -> i64 {
        time.duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_secs() as i64)
    }
}
