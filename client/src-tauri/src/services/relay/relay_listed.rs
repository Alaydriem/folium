use std::collections::HashSet;

// The repos that are on the sync server, each with its channel.
#[derive(PartialEq)]
pub(crate) struct RelayListed {
    pub repos: Vec<(String, String)>,
    // Repos over the limit of the server.
    pub left_out: u32,
}

impl RelayListed {
    // Each channel once.
    pub fn channels(&self) -> Vec<&str> {
        let mut seen = HashSet::new();
        self.repos
            .iter()
            .map(|(_, channel)| channel.as_str())
            .filter(|channel| seen.insert(*channel))
            .collect()
    }

    pub fn channel(&self, repo_id: &str) -> Option<&str> {
        self.repos
            .iter()
            .find(|(id, _)| id == repo_id)
            .map(|(_, channel)| channel.as_str())
    }
}
