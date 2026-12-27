use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::Mutex;
use rusqlite::{Connection, OptionalExtension, Row, Transaction, params};
use tauri_plugin_curia::curia;

use super::{NoteStamp, TextQuery, TextState};
use crate::services::links::{FileSet, IndexedNote, LinkForm, ParsedLink, StoredLink, Unread};

// What Folium knows of the notes of one repo, in a SQLite file. It can always be made again from
// the notes. After an error it answers with nothing and `failed` is true.
pub struct IndexStore {
    connection: Mutex<Connection>,
    failed: AtomicBool,
}

impl IndexStore {
    // Raise it when the tables change, or when `NoteParser` or `TextFold` give another result.
    const VERSION: i64 = 1;
    // The text of a larger note stays out of the search index: putting it in would hold up the
    // questions for too long.
    const LARGEST_TEXT: u64 = 1024 * 1024;
    // More beginnings than these are in nearly every note.
    const MOST_BEGINNINGS: usize = 200;
    const TABLES: &'static str = "
        CREATE TABLE repo (root TEXT NOT NULL);
        CREATE TABLE files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            path TEXT NOT NULL UNIQUE,
            size INTEGER NOT NULL,
            modified INTEGER NOT NULL,
            settled INTEGER NOT NULL,
            unread TEXT,
            may_pass INTEGER NOT NULL,
            text INTEGER NOT NULL
        );
        CREATE INDEX files_by_text ON files (text);
        CREATE TABLE links (
            file INTEGER NOT NULL,
            place INTEGER NOT NULL,
            name TEXT NOT NULL,
            is_wiki INTEGER NOT NULL,
            raw TEXT NOT NULL,
            target_from INTEGER NOT NULL,
            target_to INTEGER NOT NULL,
            target TEXT NOT NULL,
            heading TEXT,
            angled INTEGER NOT NULL,
            starts INTEGER NOT NULL,
            ends INTEGER NOT NULL,
            sentence TEXT NOT NULL,
            PRIMARY KEY (file, place)
        ) WITHOUT ROWID;
        CREATE INDEX links_by_name ON links (name);
        CREATE VIRTUAL TABLE texts USING fts5 (
            text, content = '', contentless_delete = 1, detail = none,
            tokenize = 'trigram case_sensitive 1'
        );
        CREATE VIRTUAL TABLE text_groups USING fts5vocab (texts, 'row');
    ";
    const LINK: &'static str = "files.path, links.is_wiki, links.raw, links.target_from, \
        links.target_to, links.target, links.heading, links.angled, links.starts, links.ends, \
        links.sentence";

    // Opens the database of the repo at `root`. One that is missing, damaged, of another version or
    // of another folder is made new.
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
                    curia::warn!("an index is damaged and is made again", {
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
    pub fn temporary(root: &Path) -> Result<Self, anyhow::Error> {
        let connection = Connection::open("")?;
        Self::create(&connection, &root.to_string_lossy())?;
        Ok(Self::new(connection))
    }

    // With the two files that SQLite keeps beside it.
    pub fn delete(file: &Path) -> io::Result<()> {
        for end in ["-wal", "-shm", ""] {
            let mut name = file.as_os_str().to_os_string();
            name.push(end);
            match fs::remove_file(PathBuf::from(name)) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
                _ => {}
            }
        }
        Ok(())
    }

    pub fn failed(&self) -> bool {
        self.failed.load(Ordering::SeqCst)
    }

    // What each file looked like when it was read.
    pub fn stamps(&self) -> HashMap<String, NoteStamp> {
        self.ask(|connection| {
            connection
                .prepare("SELECT path, size, modified, settled FROM files")?
                .query_map([], |row| {
                    let size: i64 = row.get(1)?;
                    let stamp = NoteStamp::new(size as u64, row.get(2)?, row.get(3)?);
                    Ok((row.get(0)?, stamp))
                })?
                .collect()
        })
    }

    pub fn put(&self, notes: &[(String, Result<IndexedNote, Unread>)]) {
        self.change(|changes| {
            for (path, note) in notes {
                Self::take_out(changes, path)?;
                Self::put_in(changes, path, note)?;
            }
            Ok(())
        });
    }

    pub fn remove(&self, paths: &[String]) {
        self.change(|changes| {
            for path in paths {
                Self::take_out(changes, path)?;
            }
            Ok(())
        });
    }

    // The files changed and are read later: their links stay until then, their text does not count.
    pub fn outdate(&self, paths: &[String]) {
        self.change(|changes| {
            for path in paths {
                if let Some((id, _)) = Self::find(changes, path)? {
                    Self::forget_text(changes, id)?;
                    changes
                        .prepare_cached("UPDATE files SET settled = 0, text = ?2 WHERE id = ?1")?
                        .execute(params![id, TextState::Left as i64])?;
                }
            }
            Ok(())
        });
    }

    pub fn unread(&self) -> BTreeMap<String, Unread> {
        self.ask(|connection| {
            connection
                .prepare(
                    "SELECT path, unread, may_pass, size, modified, settled FROM files
                     WHERE unread IS NOT NULL",
                )?
                .query_map([], |row| {
                    let size: i64 = row.get(3)?;
                    let stamp = NoteStamp::new(size as u64, row.get(4)?, row.get(5)?);
                    Ok((
                        row.get(0)?,
                        Unread::new(row.get(1)?, row.get(2)?, Some(stamp)),
                    ))
                })?
                .collect()
        })
    }

    // The notes that could be read, by path.
    pub fn notes(&self) -> Vec<String> {
        self.ask(|connection| {
            connection
                .prepare("SELECT path FROM files WHERE unread IS NULL ORDER BY path")?
                .query_map([], |row| row.get(0))?
                .collect()
        })
    }

    // The links of one note, in the order of its text.
    pub fn links(&self, path: &str) -> Vec<StoredLink> {
        let links = self.select_links("files.path = ?1", &[path]);
        links.into_iter().map(|(_, link)| link).collect()
    }

    // The links of the notes from `first` to `last`, by path and then in the order of the text.
    pub fn links_between(&self, first: &str, last: &str) -> Vec<(String, StoredLink)> {
        self.select_links("files.path BETWEEN ?1 AND ?2", &[first, last])
    }

    // The links whose target has the file name `name` or `other`, both as `FileSet::loose` gives.
    pub fn links_named(&self, name: &str, other: &str) -> Vec<(String, StoredLink)> {
        self.select_links("links.name IN (?1, ?2)", &[name, other])
    }

    // The notes that can hold the folded text `query`. Only reading them tells which do.
    pub fn candidates(&self, query: &str) -> Vec<String> {
        let query = TextQuery::new(query);
        self.ask(|connection| {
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
                    0 => None,
                    count if count > Self::MOST_BEGINNINGS => {
                        return connection
                            .prepare_cached("SELECT path FROM files WHERE unread IS NULL")?
                            .query_map([], |row| row.get(0))?
                            .collect();
                    }
                    _ => Some(TextQuery::any_group(&groups)),
                }
            } else {
                Some(query.every_group())
            };
            let mut paths: Vec<String> = connection
                .prepare_cached("SELECT path FROM files WHERE text != ?1 AND unread IS NULL")?
                .query_map([TextState::Indexed as i64], |row| row.get(0))?
                .collect::<Result<_, _>>()?;
            if let Some(wanted) = wanted {
                let found: Vec<String> = connection
                    .prepare_cached(
                        "SELECT files.path FROM texts JOIN files ON files.id = texts.rowid
                         WHERE texts MATCH ?1 AND files.text = ?2",
                    )?
                    .query_map(params![wanted, TextState::Indexed as i64], |row| row.get(0))?
                    .collect::<Result<_, _>>()?;
                paths.extend(found);
            }
            Ok(paths)
        })
    }

    // Some of the files whose text is not in the search index yet: at least one when there is one,
    // and then not more than `bytes` together.
    pub fn waiting(&self, bytes: u64) -> Vec<(i64, String)> {
        self.ask(|connection| {
            let mut statement = connection
                .prepare_cached("SELECT id, path, size FROM files WHERE text = ?1 LIMIT 256")?;
            let mut rows = statement.query([TextState::Waiting as i64])?;
            let mut found = Vec::new();
            let mut total = 0;
            while let Some(row) = rows.next()? {
                total += row.get::<_, i64>(2)? as u64;
                if !found.is_empty() && total > bytes {
                    break;
                }
                found.push((row.get(0)?, row.get(1)?));
            }
            Ok(found)
        })
    }

    pub fn count_waiting(&self) -> u64 {
        self.ask(|connection| {
            connection.query_row(
                "SELECT count(*) FROM files WHERE text = ?1",
                [TextState::Waiting as i64],
                |row| row.get::<_, i64>(0).map(|count| count as u64),
            )
        })
    }

    // Takes in folded texts by the number that `waiting` gave. A file that was put in again since
    // then has another number, and an old text does not count for it.
    pub fn put_texts(&self, texts: &[(i64, Option<String>)]) {
        self.change(|changes| {
            for (id, text) in texts {
                let state = match text {
                    Some(_) => TextState::Indexed,
                    None => TextState::Left,
                };
                let known = changes
                    .prepare_cached("UPDATE files SET text = ?2 WHERE id = ?1 AND text = ?3")?
                    .execute(params![id, state as i64, TextState::Waiting as i64])?;
                if let Some(text) = text
                    && known > 0
                {
                    changes
                        .prepare_cached("INSERT INTO texts (rowid, text) VALUES (?1, ?2)")?
                        .execute(params![id, TextQuery::stored(text)])?;
                }
            }
            Ok(())
        });
    }

    fn new(connection: Connection) -> Self {
        Self {
            connection: Mutex::new(connection),
            failed: AtomicBool::new(false),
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
            .query_row("SELECT root FROM repo", [], |row| row.get(0))
            .optional()?;
        Ok((known.as_deref() == Some(root)).then_some(connection))
    }

    // A question can then read while the disk takes in a change, and a lost power supply can cost
    // the last changes but not the file.
    fn prepare(connection: &Connection) -> Result<(), rusqlite::Error> {
        connection.query_row("PRAGMA journal_mode = WAL", [], |_| Ok(()))?;
        connection.execute_batch("PRAGMA synchronous = NORMAL")
    }

    fn create(connection: &Connection, root: &str) -> Result<(), rusqlite::Error> {
        let changes = connection.unchecked_transaction()?;
        changes.execute_batch(Self::TABLES)?;
        changes.execute("INSERT INTO repo (root) VALUES (?1)", [root])?;
        changes.pragma_update(None, "user_version", Self::VERSION)?;
        changes.commit()
    }

    fn ask<T: Default>(
        &self,
        question: impl FnOnce(&Connection) -> Result<T, rusqlite::Error>,
    ) -> T {
        if self.failed() {
            return T::default();
        }
        question(&self.connection.lock()).unwrap_or_else(|e| {
            self.failed.store(true, Ordering::SeqCst);
            curia::warn!("an index cannot be used any more", { "error": e.to_string() });
            T::default()
        })
    }

    // All of the change, or nothing of it.
    fn change(&self, change: impl FnOnce(&Transaction) -> Result<(), rusqlite::Error>) {
        self.ask(|connection| {
            let changes = connection.unchecked_transaction()?;
            change(&changes)?;
            changes.commit()
        });
    }

    fn find(changes: &Transaction, path: &str) -> Result<Option<(i64, i64)>, rusqlite::Error> {
        changes
            .prepare_cached("SELECT id, text FROM files WHERE path = ?1")?
            .query_row([path], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()
    }

    fn forget_text(changes: &Transaction, id: i64) -> Result<(), rusqlite::Error> {
        changes
            .prepare_cached(
                "DELETE FROM texts WHERE rowid = (SELECT id FROM files WHERE id = ?1 AND text = ?2)",
            )?
            .execute(params![id, TextState::Indexed as i64])?;
        Ok(())
    }

    fn take_out(changes: &Transaction, path: &str) -> Result<(), rusqlite::Error> {
        let Some((id, _)) = Self::find(changes, path)? else {
            return Ok(());
        };
        Self::forget_text(changes, id)?;
        changes
            .prepare_cached("DELETE FROM links WHERE file = ?1")?
            .execute([id])?;
        changes
            .prepare_cached("DELETE FROM files WHERE id = ?1")?
            .execute([id])?;
        Ok(())
    }

    fn put_in(
        changes: &Transaction,
        path: &str,
        note: &Result<IndexedNote, Unread>,
    ) -> Result<(), rusqlite::Error> {
        let (stamp, unread) = match note {
            Ok(note) => (Some(note.stamp), None),
            Err(unread) => (unread.stamp, Some(unread)),
        };
        // A file that could not even be looked at is read again at the next chance.
        let stamp = stamp.unwrap_or_else(|| NoteStamp::new(0, 0, false));
        let may_pass = unread.is_some_and(|unread| unread.may_pass);
        let state = if unread.is_some() || stamp.size > Self::LARGEST_TEXT {
            TextState::Left
        } else {
            TextState::Waiting
        };
        changes
            .prepare_cached(
                "INSERT INTO files (path, size, modified, settled, unread, may_pass, text)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?
            .execute(params![
                path,
                stamp.size as i64,
                stamp.modified,
                stamp.settled && !may_pass,
                unread.map(|unread| &unread.reason),
                may_pass,
                state as i64,
            ])?;
        let Ok(note) = note else {
            return Ok(());
        };
        let id = changes.last_insert_rowid();
        let mut insert = changes.prepare_cached(
            "INSERT INTO links (file, place, name, is_wiki, raw, target_from, target_to, target,
                                heading, angled, starts, ends, sentence)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        )?;
        for (place, StoredLink { raw, link }) in note.links.iter().enumerate() {
            insert.execute(params![
                id,
                place as i64,
                FileSet::loose(FileSet::name_of(&link.target)),
                link.form == LinkForm::Wiki,
                raw,
                link.target_span.start as i64,
                link.target_span.end as i64,
                link.target,
                link.heading,
                link.angled,
                link.start,
                link.end,
                link.sentence,
            ])?;
        }
        Ok(())
    }

    fn select_links(&self, wanted: &str, values: &[&str]) -> Vec<(String, StoredLink)> {
        let question = format!(
            "SELECT {} FROM links JOIN files ON files.id = links.file
             WHERE {wanted} ORDER BY files.path, links.place",
            Self::LINK
        );
        self.ask(|connection| {
            connection
                .prepare_cached(&question)?
                .query_map(rusqlite::params_from_iter(values), Self::link)?
                .collect()
        })
    }

    fn link(row: &Row) -> Result<(String, StoredLink), rusqlite::Error> {
        let raw: String = row.get(2)?;
        let (from, to): (i64, i64) = (row.get(3)?, row.get(4)?);
        let target_span = from as usize..to as usize;
        // A damaged row must not stop the app.
        if raw.get(target_span.clone()).is_none() {
            return Err(rusqlite::Error::IntegralValueOutOfRange(3, from));
        }
        let link = ParsedLink {
            form: if row.get(1)? {
                LinkForm::Wiki
            } else {
                LinkForm::Markdown
            },
            span: 0..raw.len(),
            target_span,
            target: row.get(5)?,
            heading: row.get(6)?,
            angled: row.get(7)?,
            start: row.get(8)?,
            end: row.get(9)?,
            sentence: row.get(10)?,
        };
        Ok((row.get(0)?, StoredLink { raw, link }))
    }
}
