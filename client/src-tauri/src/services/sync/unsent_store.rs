use std::fs;
use std::io;
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

use common::structs::TroubleKind;
use parking_lot::Mutex;
use tauri_plugin_curia::curia;

use super::Unsent;
use super::retry_rule::RetryRule;
use crate::services::files::AtomicFile;

// The mark of each repo with unsent work. It has a file of its own, because a sync writes its
// record back at the end and would lose a change that came during the sync.
pub(crate) struct UnsentStore {
    folder: PathBuf,
    // One change of a mark at a time.
    changing: Mutex<()>,
}

impl UnsentStore {
    pub const MAX_TRIES: u32 = 5;
    const SUFFIX: &'static str = ".unsent.json";

    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            folder: data_dir.join("sync"),
            changing: Mutex::new(()),
        }
    }

    // A mark that cannot be read still says that something was not sent.
    pub fn load(&self, repo_id: &str) -> Option<Unsent> {
        let file = self.file(repo_id);
        let read = match fs::read(&file) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return None,
            Err(e) => Err(e.to_string()),
        };
        Some(read.unwrap_or_else(|error| {
            curia::warn!("could not read the mark of unsent work", {
                "repo_id": repo_id,
                "error": error,
            });
            let written = fs::metadata(&file).and_then(|data| data.modified()).ok();
            let since = written.and_then(|time| time.duration_since(UNIX_EPOCH).ok());
            Unsent {
                since_ms: since.map_or(0, |since| since.as_millis() as u64),
                ..Unsent::default()
            }
        }))
    }

    // Some repo has work that a sync could send now.
    pub fn any_to_send(&self) -> bool {
        fs::read_dir(&self.folder)
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter_map(|name| self.load(name.strip_suffix(Self::SUFFIX)?))
            .any(|mark| !mark.hold)
    }

    pub fn mark(&self, repo_id: &str, now_ms: u64) {
        let _changing = self.changing.lock();
        let mut mark = self.load(repo_id).unwrap_or_else(|| Unsent {
            since_ms: now_ms,
            ..Unsent::default()
        });
        mark.change = now_ms.max(mark.change + 1);
        self.save(repo_id, &mark);
    }

    // Everything up to `change` is on the server. A later change came after `read_ms`.
    pub fn sent(&self, repo_id: &str, change: u64, read_ms: u64) {
        let _changing = self.changing.lock();
        let Some(mark) = self.load(repo_id) else {
            return;
        };
        if mark.change == change {
            self.delete(repo_id);
            return;
        }
        self.save(
            repo_id,
            &Unsent {
                since_ms: mark.since_ms.max(read_ms),
                change: mark.change,
                ..Unsent::default()
            },
        );
    }

    // For a sync that found nothing to send. False when a change came after it read the files.
    pub fn nothing_waits(&self, repo_id: &str, change: u64) -> bool {
        let _changing = self.changing.lock();
        let same = self.load(repo_id).is_none_or(|mark| mark.change == change);
        if same {
            self.delete(repo_id);
        }
        same
    }

    // `files` is None when the sync ended before it counted them.
    pub fn failed(&self, repo_id: &str, files: Option<u32>, rule: RetryRule, now_ms: u64) {
        let _changing = self.changing.lock();
        let mut mark = match self.load(repo_id) {
            Some(mark) => mark,
            None if files.is_some_and(|files| files > 0) => Unsent {
                since_ms: now_ms,
                ..Unsent::default()
            },
            None => return,
        };
        mark.files = files.unwrap_or(mark.files);
        // The clock of the device was set back.
        mark.since_ms = mark.since_ms.min(now_ms);
        if rule == RetryRule::Counted {
            mark.tries = mark.tries.saturating_add(1);
        }
        let used_up = mark.tries >= Self::MAX_TRIES;
        mark.hold = match rule {
            RetryRule::Person => true,
            RetryRule::Counted => used_up,
            // The server was not asked, so a hold that the person ended stays ended.
            RetryRule::Later => mark.hold && used_up,
        };
        self.save(repo_id, &mark);
    }

    // Folium starts: each repo gets its tries again.
    pub fn fresh_start(&self, repo_id: &str) {
        let _changing = self.changing.lock();
        if let Some(mut mark) = self.load(repo_id) {
            mark.tries = 0;
            mark.hold = false;
            self.save(repo_id, &mark);
        }
    }

    // The person is back: one more try. The count stays, because the bar shows it.
    pub fn end_hold(&self, repo_id: &str) {
        let _changing = self.changing.lock();
        if let Some(mut mark) = self.load(repo_id)
            && mark.hold
        {
            mark.hold = false;
            self.save(repo_id, &mark);
        }
    }

    pub fn tell(&self, repo_id: &str, told: Option<TroubleKind>) {
        let _changing = self.changing.lock();
        if let Some(mut mark) = self.load(repo_id)
            && mark.told != told
        {
            mark.told = told;
            self.save(repo_id, &mark);
        }
    }

    pub fn plan(&self, repo_id: &str, at_ms: u64) {
        let _changing = self.changing.lock();
        if let Some(mut mark) = self.load(repo_id)
            && mark.planned_ms != at_ms
        {
            mark.planned_ms = at_ms;
            self.save(repo_id, &mark);
        }
    }

    pub fn remove(&self, repo_id: &str) {
        let _changing = self.changing.lock();
        self.delete(repo_id);
    }

    fn delete(&self, repo_id: &str) {
        match fs::remove_file(self.file(repo_id)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => {
                curia::warn!("could not remove the mark of unsent work", {
                    "repo_id": repo_id,
                    "error": e.to_string(),
                });
            }
            _ => {}
        }
    }

    fn save(&self, repo_id: &str, mark: &Unsent) {
        let saved = fs::create_dir_all(&self.folder)
            .map_err(anyhow::Error::from)
            .and_then(|()| Ok(serde_json::to_vec(mark)?))
            .and_then(|bytes| AtomicFile::write(&self.file(repo_id), &bytes));
        if let Err(e) = saved {
            curia::warn!("could not save the mark of unsent work", {
                "repo_id": repo_id,
                "error": e.to_string(),
            });
        }
    }

    fn file(&self, repo_id: &str) -> PathBuf {
        self.folder.join(format!("{repo_id}{}", Self::SUFFIX))
    }
}
