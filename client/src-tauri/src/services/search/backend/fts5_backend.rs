use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::io;
use std::path::Path;

use parking_lot::Mutex;
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use tauri_plugin_curia::curia;

use super::{SearchBackend, SearchText, TextQuery, TextState};
use crate::services::index_store::{IndexStore, NoteStamp};

// The search text of one notebook in an SQLite database of its own, with an FTS5 table of the
// groups of three letters. It can always be made again from the files.
pub struct Fts5Backend {
    connection: Mutex<Connection>,
}

impl Fts5Backend {
    pub const EXTENSION: &'static str = "search.sqlite";

    // Raise it when the tables change, or when `TextFold` gives another result.
    const VERSION: i64 = 1;
    // More beginnings than these are in nearly every file.
    const MOST_BEGINNINGS: usize = 200;
    const TABLES: &'static str = "
        CREATE TABLE notebook (root TEXT NOT NULL);
        CREATE TABLE files (
            id INTEGER PRIMARY KEY,
            path TEXT NOT NULL UNIQUE,
            size INTEGER NOT NULL,
            modified INTEGER NOT NULL,
            settled INTEGER NOT NULL,
            state INTEGER NOT NULL,
            page TEXT
        );
        CREATE VIRTUAL TABLE texts USING fts5 (
            text, content = '', contentless_delete = 1, detail = none,
            tokenize = 'trigram case_sensitive 1'
        );
        CREATE VIRTUAL TABLE text_groups USING fts5vocab (texts, 'row');
    ";

    // Opens the database of the notebook at `root`. One that is missing, damaged, of another
    // version or of another folder is made new.
    pub fn open(file: &Path, root: &Path) -> Result<Self, anyhow::Error> {
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        let root = root.to_string_lossy();
        if file.exists() {
            match Self::known(file, &root) {
                Ok(Some(connection)) => return Ok(Self::new(connection)),
                Ok(None) => {}
                Err(e) => {
                    curia::warn!("a search database is damaged and is made again", {
                        "error": e.to_string(),
                    });
                }
            }
            Self::delete(file)?;
        }
        let connection = Connection::open(file)?;
        Self::prepare(&connection)?;
        Self::create(&connection, &root)?;
        Ok(Self::new(connection))
    }

    // A database that is gone when it is closed.
    pub fn temporary() -> Result<Self, anyhow::Error> {
        let connection = Connection::open("")?;
        Self::create(&connection, "")?;
        Ok(Self::new(connection))
    }

    // Whether the entry of the index folder is a database of this backend.
    pub fn owns(entry: &Path) -> bool {
        entry.file_name().is_some_and(|name| {
            name.to_string_lossy()
                .ends_with(&format!(".{}", Self::EXTENSION))
        })
    }

    pub fn delete(file: &Path) -> io::Result<()> {
        IndexStore::delete(file)
    }

    fn new(connection: Connection) -> Self {
        Self {
            connection: Mutex::new(connection),
        }
    }

    // None for a database of another version or another folder.
    fn known(file: &Path, root: &str) -> Result<Option<Connection>, rusqlite::Error> {
        let connection = Connection::open(file)?;
        Self::prepare(&connection)?;
        let version: i64 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        if version != Self::VERSION {
            return Ok(None);
        }
        let known: Option<String> = connection
            .query_row("SELECT root FROM notebook", [], |row| row.get(0))
            .optional()?;
        Ok((known.as_deref() == Some(root)).then_some(connection))
    }

    // A question can then read while the disk takes in a change.
    fn prepare(connection: &Connection) -> Result<(), rusqlite::Error> {
        connection.query_row("PRAGMA journal_mode = WAL", [], |_| Ok(()))?;
        connection.execute_batch("PRAGMA synchronous = NORMAL")
    }

    fn create(connection: &Connection, root: &str) -> Result<(), rusqlite::Error> {
        let changes = connection.unchecked_transaction()?;
        changes.execute_batch(Self::TABLES)?;
        changes.execute("INSERT INTO notebook (root) VALUES (?1)", [root])?;
        changes.pragma_update(None, "user_version", Self::VERSION)?;
        changes.commit()
    }

    // All of the change, or nothing of it.
    fn change(
        &self,
        change: impl FnOnce(&Transaction) -> Result<(), rusqlite::Error>,
    ) -> Result<(), anyhow::Error> {
        let connection = self.connection.lock();
        let changes = connection.unchecked_transaction()?;
        change(&changes)?;
        Ok(changes.commit()?)
    }

    fn take_out(changes: &Transaction, path: &str) -> Result<(), rusqlite::Error> {
        let known: Option<(i64, i64)> = changes
            .prepare_cached("SELECT id, state FROM files WHERE path = ?1")?
            .query_row([path], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()?;
        let Some((id, state)) = known else {
            return Ok(());
        };
        if state == TextState::Indexed as i64 {
            changes
                .prepare_cached("DELETE FROM texts WHERE rowid = ?1")?
                .execute([id])?;
        }
        changes
            .prepare_cached("DELETE FROM files WHERE id = ?1")?
            .execute([id])?;
        Ok(())
    }

    fn put_in(changes: &Transaction, text: &SearchText) -> Result<(), rusqlite::Error> {
        let state = match text.folded {
            Some(_) => TextState::Indexed,
            None => TextState::NameOnly,
        };
        changes
            .prepare_cached(
                "INSERT INTO files (path, size, modified, settled, state, page)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )?
            .execute(params![
                text.path,
                text.stamp.size as i64,
                text.stamp.modified,
                text.stamp.settled,
                state as i64,
                text.page,
            ])?;
        if let Some(folded) = &text.folded {
            let id = changes.last_insert_rowid();
            changes
                .prepare_cached("INSERT INTO texts (rowid, text) VALUES (?1, ?2)")?
                .execute(params![id, TextQuery::stored(folded)])?;
        }
        Ok(())
    }

    fn select_paths(
        connection: &Connection,
        question: &str,
        values: impl rusqlite::Params,
    ) -> Result<BTreeSet<String>, rusqlite::Error> {
        connection
            .prepare_cached(question)?
            .query_map(values, |row| row.get(0))?
            .collect()
    }
}

impl SearchBackend for Fts5Backend {
    fn put(&self, texts: &[SearchText]) -> Result<(), anyhow::Error> {
        self.change(|changes| {
            for text in texts {
                Self::take_out(changes, &text.path)?;
                Self::put_in(changes, text)?;
            }
            Ok(())
        })
    }

    fn forget(&self, paths: &[String]) -> Result<(), anyhow::Error> {
        self.change(|changes| {
            for path in paths {
                Self::take_out(changes, path)?;
            }
            Ok(())
        })
    }

    fn waiting(&self, files: &[(String, NoteStamp)]) -> Result<Vec<String>, anyhow::Error> {
        let known: HashMap<String, NoteStamp> = self
            .connection
            .lock()
            .prepare_cached("SELECT path, size, modified, settled FROM files")?
            .query_map([], |row| {
                let size: i64 = row.get(1)?;
                let stamp = NoteStamp::new(size as u64, row.get(2)?, row.get(3)?);
                Ok((row.get(0)?, stamp))
            })?
            .collect::<Result<_, _>>()?;
        Ok(files
            .iter()
            .filter(|(path, stamp)| known.get(path) != Some(stamp))
            .map(|(path, _)| path.clone())
            .collect())
    }

    // The index knows only which groups of three letters a file has.
    fn can_hold(&self, word: &str) -> Result<BTreeSet<String>, anyhow::Error> {
        let query = TextQuery::new(word);
        let connection = self.connection.lock();
        let wanted = if query.is_short() {
            let (from, to) = query.range();
            let groups: Vec<String> = connection
                .prepare_cached(
                    "SELECT term FROM text_groups WHERE term >= ?1 AND term < ?2 LIMIT ?3",
                )?
                .query_map(params![from, to, Self::MOST_BEGINNINGS as i64 + 1], |row| {
                    row.get(0)
                })?
                .collect::<Result<_, _>>()?;
            match groups.len() {
                0 => return Ok(BTreeSet::new()),
                count if count > Self::MOST_BEGINNINGS => {
                    return Ok(Self::select_paths(
                        &connection,
                        "SELECT path FROM files WHERE state = ?1",
                        [TextState::Indexed as i64],
                    )?);
                }
                _ => TextQuery::any_group(&groups),
            }
        } else {
            query.every_group()
        };
        Ok(Self::select_paths(
            &connection,
            "SELECT files.path FROM texts JOIN files ON files.id = texts.rowid
             WHERE texts MATCH ?1",
            [wanted],
        )?)
    }

    fn paths(&self) -> Result<BTreeSet<String>, anyhow::Error> {
        let connection = self.connection.lock();
        Ok(Self::select_paths(
            &connection,
            "SELECT path FROM files",
            [],
        )?)
    }

    fn page(&self, path: &str) -> Result<Option<String>, anyhow::Error> {
        let page: Option<Option<String>> = self
            .connection
            .lock()
            .prepare_cached("SELECT page FROM files WHERE path = ?1")?
            .query_row([path], |row| row.get(0))
            .optional()?;
        Ok(page.flatten())
    }
}
