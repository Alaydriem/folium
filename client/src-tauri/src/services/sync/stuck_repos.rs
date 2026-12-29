use tokio::sync::watch;

use super::StuckRepo;

// The repos that stand still, by name, and each change of that list.
pub(crate) struct StuckRepos {
    list: watch::Sender<Vec<StuckRepo>>,
}

impl StuckRepos {
    pub fn new() -> Self {
        Self {
            list: watch::Sender::new(Vec::new()),
        }
    }

    pub fn watch(&self) -> watch::Receiver<Vec<StuckRepo>> {
        self.list.subscribe()
    }

    pub fn add(&self, id: &str, name: &str) {
        self.change(|list| {
            list.retain(|repo| repo.id != id);
            list.push(StuckRepo {
                id: id.to_string(),
                name: name.to_string(),
            });
        });
    }

    // Only for a repo that is listed.
    pub fn rename(&self, id: &str, name: &str) {
        self.change(|list| {
            if let Some(repo) = list.iter_mut().find(|repo| repo.id == id) {
                repo.name = name.to_string();
            }
        });
    }

    pub fn remove(&self, id: &str) {
        self.change(|list| list.retain(|repo| repo.id != id));
    }

    // Those who watch hear only of a list that differs.
    fn change(&self, change: impl FnOnce(&mut Vec<StuckRepo>)) {
        self.list.send_if_modified(|list| {
            let before = list.clone();
            change(list);
            list.sort_by_cached_key(|repo| (repo.name.to_lowercase(), repo.id.clone()));
            *list != before
        });
    }
}
