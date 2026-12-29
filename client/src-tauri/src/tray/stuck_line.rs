use crate::services::sync::StuckRepo;

// What the icon by the clock says of the repos that stand still.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StuckLine {
    // The repo that a choice of the line opens.
    pub repo_id: String,
    pub text: String,
}

impl StuckLine {
    // It holds the name of a repo and nothing else of it.
    pub fn of(stuck: &[StuckRepo]) -> Option<Self> {
        let first = stuck.first()?;
        let text = match stuck.len() {
            1 => format!("{} is not syncing", first.name),
            count => format!("{count} notebooks are not syncing"),
        };
        Some(Self {
            repo_id: first.id.clone(),
            text,
        })
    }
}
