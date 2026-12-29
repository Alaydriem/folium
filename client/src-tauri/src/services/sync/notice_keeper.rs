use common::structs::{Notice, Repo, TroubleKind};
use common::traits::SyncHost;
use tauri_plugin_curia::curia;

use super::run_outcome::RunOutcome;
use super::sync_context::SyncContext;
use super::trouble_finder::TroubleFinder;
use super::unsent::Unsent;

// Decides when the phone tells the person, outside Folium, that a repo does not sync.
pub(crate) struct NoticeKeeper<'a> {
    context: &'a SyncContext,
}

impl<'a> NoticeKeeper<'a> {
    pub fn new(context: &'a SyncContext) -> Self {
        Self { context }
    }

    // After each sync, also one that failed.
    pub fn after_run(&self, repo: &Repo) {
        let Some(mut mark) = self.context.unsent.load(&repo.id) else {
            self.forget(&repo.id);
            return;
        };
        if self.context.paused() {
            return;
        }
        self.settle(repo, &mut mark);
        let trouble = self.context.find_trouble(repo).map(|trouble| trouble.kind);
        let outcome = self.context.slot(&repo.id).status.lock().outcome.clone();
        // The repo syncs, and only a change that came during the sync still waits.
        if trouble.is_none() && outcome == Some(RunOutcome::Done) {
            self.tell(repo, &mut mark, None);
            self.context.host.clear(&repo.id);
        }
        if !self.context.is_away() {
            return;
        }
        if let Some(kind) = trouble
            && Self::is_news(&mark, kind)
        {
            self.show(repo, &mut mark, kind);
        }
        self.plan(repo, &mark);
    }

    // The system shows the notice after a day, also when it never runs Folium again.
    pub fn left(&self) {
        if self.context.paused() {
            return;
        }
        for (repo, mut mark) in self.waiting() {
            self.settle(&repo, &mut mark);
            if Self::is_late(&mark) && Self::is_news(&mark, TroubleKind::Old) {
                self.show(&repo, &mut mark, TroubleKind::Old);
            }
            self.plan(&repo, &mark);
        }
    }

    pub fn came_back(&self) {
        for (repo, mut mark) in self.waiting() {
            self.settle(&repo, &mut mark);
            self.unplan(&repo);
        }
    }

    // Nothing of this repo waits, or it no longer syncs.
    pub fn forget(&self, repo_id: &str) {
        self.context.host.unplan(repo_id);
        self.context.host.clear(repo_id);
    }

    // The time of a planned notice came, so the system has shown it.
    fn settle(&self, repo: &Repo, mark: &mut Unsent) {
        let came = mark.planned_ms != 0 && mark.planned_ms <= SyncContext::now_ms();
        if came && Self::is_news(mark, TroubleKind::Old) {
            self.tell(repo, mark, Some(TroubleKind::Old));
        }
    }

    // The age alone is no new problem when the person knows of another one.
    fn is_news(mark: &Unsent, kind: TroubleKind) -> bool {
        match mark.told {
            None => true,
            Some(told) => told != kind && kind != TroubleKind::Old,
        }
    }

    fn late_at_ms(mark: &Unsent) -> u64 {
        mark.since_ms.saturating_add(TroubleFinder::OLD_MS)
    }

    fn is_late(mark: &Unsent) -> bool {
        Self::late_at_ms(mark) <= SyncContext::now_ms()
    }

    fn tell(&self, repo: &Repo, mark: &mut Unsent, told: Option<TroubleKind>) {
        mark.told = told;
        self.context.unsent.tell(&repo.id, told);
    }

    // The planned notice goes first: on iOS both have the same name.
    fn show(&self, repo: &Repo, mark: &mut Unsent, kind: TroubleKind) {
        self.tell(repo, mark, Some(kind));
        self.unplan(repo);
        self.context.host.show(&Self::notice(repo, mark));
    }

    // A person who knows of the problem gets no second notice for its age.
    fn plan(&self, repo: &Repo, mark: &Unsent) {
        if mark.told.is_some() || Self::is_late(mark) {
            return;
        }
        let at_ms = Self::late_at_ms(mark);
        self.context.unsent.plan(&repo.id, at_ms);
        self.context.host.plan(&Self::notice(repo, mark), at_ms);
        // A sync that ended in the meantime took the mark away before this plan was there.
        if self.context.unsent.load(&repo.id).is_none() {
            self.forget(&repo.id);
        }
    }

    pub fn unplan(&self, repo: &Repo) {
        self.context.unsent.plan(&repo.id, 0);
        self.context.host.unplan(&repo.id);
    }

    // A lock screen can show it, so it holds no note name, no address and no word of a server.
    fn notice(repo: &Repo, mark: &Unsent) -> Notice {
        let waits = match mark.files {
            0 => String::new(),
            1 => " 1 change is only on this phone.".to_string(),
            files => format!(" {files} changes are only on this phone."),
        };
        Notice {
            repo_id: repo.id.clone(),
            text: format!("{} is not syncing.{waits}", repo.name),
        }
    }

    fn waiting(&self) -> Vec<(Repo, Unsent)> {
        let repos = self.context.repos.stored().unwrap_or_else(|e| {
            curia::warn!("could not read the repos", { "error": e.to_string() });
            Vec::new()
        });
        repos
            .into_iter()
            .filter(|repo| repo.settings.sync_on)
            .filter_map(|repo| {
                let mark = self.context.unsent.load(&repo.id)?;
                Some((repo, mark))
            })
            .collect()
    }
}
