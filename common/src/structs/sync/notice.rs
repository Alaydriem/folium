// What a phone tells the person about a repo that does not sync, outside the app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    pub repo_id: String,
    pub text: String,
}
