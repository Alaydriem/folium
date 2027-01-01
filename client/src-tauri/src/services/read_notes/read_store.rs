use std::collections::HashMap;
use std::fs;
use std::path::Path;

use rusqlite::{Connection, ErrorCode, OptionalExtension, params};
use tauri_plugin_curia::curia;

use super::read_row::ReadRow;
use crate::services::index_store::IndexStore;

// The rows of all notebooks, in one SQLite file. The rows that just went are also kept in memory,
// because the file of a renamed note can be seen to go before the rename is told.
pub(super) struct ReadStore {
    connection: Connection,
    gone: Vec<(String, String, ReadRow)>,
}

impl ReadStore {
    const VERSION: i64 = 1;
    // A copy that is deleted is also overwritten in the file.
    const SETTINGS: &'static str = "
        PRAGMA synchronous = NORMAL;
        PRAGMA secure_delete = ON;
    ";
    const TABLES: &'static str = "
        CREATE TABLE notebooks (repo TEXT PRIMARY KEY);
        CREATE TABLE files (
            repo TEXT NOT NULL,
            path TEXT NOT NULL,
            size INTEGER,
            modified INTEGER,
            flagged INTEGER,
            unsent INTEGER NOT NULL,
            copy BLOB,
            PRIMARY KEY (repo, path)
        );
    ";
    const GONE_KEPT: usize = 1000;

    // One that is missing, damaged or of another version is made new.
    pub fn open(file: &Path) -> Result<Self, anyhow::Error> {
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        if file.exists() {
            match Self::known(file) {
                Ok(Some(connection)) => return Ok(Self::new(connection)),
                Ok(None) => {}
                Err(_) => curia::warn!("the read notes are damaged and are made again"),
            }
            IndexStore::delete(file)?;
        }
        let connection = Connection::open(file)?;
        Self::prepare(&connection)?;
        let changes = connection.unchecked_transaction()?;
        changes.execute_batch(Self::TABLES)?;
        changes.pragma_update(None, "user_version", Self::VERSION)?;
        changes.commit()?;
        Ok(Self::new(connection))
    }

    pub fn is_damage(error: &rusqlite::Error) -> bool {
        matches!(
            error.sqlite_error_code(),
            Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase)
        )
    }

    pub fn row(&self, repo: &str, path: &str) -> Result<Option<ReadRow>, rusqlite::Error> {
        self.connection
            .query_row(
                "SELECT size, modified, flagged, unsent, copy FROM files
                 WHERE repo = ?1 AND path = ?2",
                [repo, path],
                |row| {
                    let size: Option<i64> = row.get(0)?;
                    let modified: Option<i64> = row.get(1)?;
                    let flagged: Option<i64> = row.get(2)?;
                    Ok(ReadRow {
                        stamp: size.map(|size| size as u64).zip(modified),
                        flagged_ms: flagged.map(|at| at as u64),
                        unsent: row.get(3)?,
                        copy: row.get(4)?,
                    })
                },
            )
            .optional()
    }

    pub fn put(&mut self, repo: &str, path: &str, row: &ReadRow) -> Result<(), rusqlite::Error> {
        self.connection.execute(
            "INSERT OR REPLACE INTO files (repo, path, size, modified, flagged, unsent, copy)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                repo,
                path,
                row.stamp.map(|(size, _)| size as i64),
                row.stamp.map(|(_, modified)| modified),
                row.flagged_ms.map(|at| at as i64),
                row.unsent,
                row.copy,
            ],
        )?;
        // A new file at this path is not the one that went.
        self.gone
            .retain(|(gone_repo, gone, _)| gone_repo != repo || gone != path);
        Ok(())
    }

    // Takes out the entry at `path` and all below it.
    pub fn remove(&mut self, repo: &str, path: &str) -> Result<(), rusqlite::Error> {
        for path in self.at_or_below(repo, path)? {
            if let Some(row) = self.row(repo, &path)? {
                self.delete(repo, &path)?;
                self.gone
                    .retain(|(gone_repo, gone, _)| gone_repo != repo || *gone != path);
                self.gone.push((repo.to_string(), path, row));
            }
        }
        let over = self.gone.len().saturating_sub(Self::GONE_KEPT);
        self.gone.drain(..over);
        Ok(())
    }

    // Takes the rows of `from`, and of all below it, to `to`. Gives the new paths.
    pub fn moved(
        &mut self,
        repo: &str,
        from: &str,
        to: &str,
    ) -> Result<Vec<String>, rusqlite::Error> {
        let below = |path: &str| {
            path.strip_prefix(from)
                .filter(|rest| rest.is_empty() || rest.starts_with('/'))
                .map(|rest| format!("{to}{rest}"))
        };
        let mut taken = Vec::new();
        for path in self.at_or_below(repo, from)? {
            if let (Some(new), Some(row)) = (below(&path), self.row(repo, &path)?) {
                self.delete(repo, &path)?;
                taken.push((new, row));
            }
        }
        for (gone_repo, path, row) in std::mem::take(&mut self.gone) {
            match below(&path).filter(|_| gone_repo == repo) {
                Some(new) if !taken.iter().any(|(there, _)| *there == new) => {
                    taken.push((new, row));
                }
                Some(_) => {}
                None => self.gone.push((gone_repo, path, row)),
            }
        }
        let mut paths = Vec::new();
        for (path, row) in taken {
            self.put(repo, &path, &row)?;
            paths.push(path);
        }
        Ok(paths)
    }

    // Size and time of each file that has them.
    pub fn stamps(&self, repo: &str) -> Result<HashMap<String, (u64, i64)>, rusqlite::Error> {
        self.connection
            .prepare(
                "SELECT path, size, modified FROM files
                 WHERE repo = ?1 AND size IS NOT NULL AND modified IS NOT NULL",
            )?
            .query_map([repo], |row| {
                let size: i64 = row.get(1)?;
                Ok((row.get(0)?, (size as u64, row.get(2)?)))
            })?
            .collect()
    }

    // All that `work` writes is kept together, or none of it.
    pub fn together(
        &mut self,
        work: impl FnOnce(&mut Self) -> Result<(), rusqlite::Error>,
    ) -> Result<(), rusqlite::Error> {
        self.connection.execute_batch("BEGIN")?;
        let done = work(self).and_then(|()| self.connection.execute_batch("COMMIT"));
        if done.is_err() {
            self.connection.execute_batch("ROLLBACK")?;
        }
        done
    }

    pub fn paths(&self, repo: &str) -> Result<Vec<String>, rusqlite::Error> {
        self.list("SELECT path FROM files WHERE repo = ?1 ORDER BY path", repo)
    }

    pub fn unsent(&self, repo: &str) -> Result<Vec<String>, rusqlite::Error> {
        self.list(
            "SELECT path FROM files WHERE repo = ?1 AND unsent ORDER BY path",
            repo,
        )
    }

    // Whether the files of this notebook were looked at before.
    pub fn knows(&self, repo: &str) -> Result<bool, rusqlite::Error> {
        self.connection
            .query_row(
                "SELECT 1 FROM notebooks WHERE repo = ?1",
                [repo],
                |_| Ok(()),
            )
            .optional()
            .map(|found| found.is_some())
    }

    pub fn know(&self, repo: &str) -> Result<(), rusqlite::Error> {
        self.connection
            .execute("INSERT OR IGNORE INTO notebooks (repo) VALUES (?1)", [repo])?;
        Ok(())
    }

    pub fn notebooks(&self) -> Result<Vec<String>, rusqlite::Error> {
        self.connection
            .prepare("SELECT repo FROM notebooks UNION SELECT repo FROM files")?
            .query_map([], |row| row.get(0))?
            .collect()
    }

    pub fn forget(&mut self, repo: &str) -> Result<(), rusqlite::Error> {
        self.gone.retain(|(gone_repo, _, _)| gone_repo != repo);
        self.connection
            .execute("DELETE FROM files WHERE repo = ?1", [repo])?;
        self.connection
            .execute("DELETE FROM notebooks WHERE repo = ?1", [repo])?;
        Ok(())
    }

    fn new(connection: Connection) -> Self {
        Self {
            connection,
            gone: Vec::new(),
        }
    }

    // None for a database of another version.
    fn known(file: &Path) -> Result<Option<Connection>, rusqlite::Error> {
        let connection = Connection::open(file)?;
        Self::prepare(&connection)?;
        let version: i64 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        Ok((version == Self::VERSION).then_some(connection))
    }

    fn prepare(connection: &Connection) -> Result<(), rusqlite::Error> {
        connection.query_row("PRAGMA journal_mode = WAL", [], |_| Ok(()))?;
        connection.execute_batch(Self::SETTINGS)
    }

    fn delete(&self, repo: &str, path: &str) -> Result<(), rusqlite::Error> {
        self.connection.execute(
            "DELETE FROM files WHERE repo = ?1 AND path = ?2",
            [repo, path],
        )?;
        Ok(())
    }

    fn at_or_below(&self, repo: &str, path: &str) -> Result<Vec<String>, rusqlite::Error> {
        // "0" is the character after "/", so this is the range of all paths below.
        self.connection
            .prepare(
                "SELECT path FROM files
                 WHERE repo = ?1 AND (path = ?2 OR (path > ?2 || '/' AND path < ?2 || '0'))",
            )?
            .query_map([repo, path], |row| row.get(0))?
            .collect()
    }

    fn list(&self, question: &str, repo: &str) -> Result<Vec<String>, rusqlite::Error> {
        self.connection
            .prepare(question)?
            .query_map([repo], |row| row.get(0))?
            .collect()
    }
}
