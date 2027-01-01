use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;

use common::request::SaveRequest;
use common::response::SaveOutcome;
use common::structs::{
    Attachment, Document, EntryKind, NoteLinks, RenamePreview, RepoPath, ResolvedLink, TextEdit,
    TrashItem,
};
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::error::RecvError;
use tokio_util::sync::CancellationToken;

use super::{
    FileSet, HiddenPicture, IndexKeeper, LinkResolver, LinkRewriter, LinkWriter, NamedText,
    NoteParser, OtherLinks, RenameJournal, RepoIndex, StoredLink,
};
use crate::events::EventBus;
use crate::services::artifacts::ArtifactStorage;
use crate::services::files::{FileRetry, FileService, NoteFolder, SourceText, TreeBuilder};
use crate::services::outside::{OutsideBoard, OutsideLinks};
use crate::services::read_notes::ReadNotes;
use crate::services::repos::RepoService;

pub struct LinkService {
    repos: Arc<RepoService>,
    files: Arc<FileService>,
    events: EventBus,
    shutdown: CancellationToken,
    index: Arc<IndexKeeper>,
    storage: Arc<ArtifactStorage>,
    journal: Arc<RenameJournal>,
    read_notes: Arc<ReadNotes>,
}

impl LinkService {
    // How often an added link is tried again when the note changes at the same moment.
    const APPEND_TRIES: u32 = 3;

    pub fn new(
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        events: EventBus,
        shutdown: CancellationToken,
        storage: Arc<ArtifactStorage>,
        data_dir: PathBuf,
        read_notes: Arc<ReadNotes>,
    ) -> Self {
        let journal = Arc::new(RenameJournal::new(&data_dir));
        let index = IndexKeeper::new_shared(repos.clone(), &events);
        Self {
            repos,
            files,
            events,
            shutdown,
            index,
            storage,
            journal,
            read_notes,
        }
    }

    pub fn new_shared(
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        events: EventBus,
        shutdown: CancellationToken,
        storage: Arc<ArtifactStorage>,
        data_dir: PathBuf,
        read_notes: Arc<ReadNotes>,
    ) -> Arc<Self> {
        Arc::new(Self::new(
            repos, files, events, shutdown, storage, data_dir, read_notes,
        ))
    }

    // Finishes the renames that did not end, builds the index of every repo, and follows the
    // changes from then on.
    pub async fn start(&self) {
        let mut wake = self.events.subscribe();
        self.recover_all().await;
        self.index.build_all().await;
        let index = self.index.clone();
        let shutdown = self.shutdown.clone();
        tokio::spawn(async move {
            loop {
                let event = tokio::select! {
                    () = shutdown.cancelled() => break,
                    event = wake.recv() => event,
                };
                if matches!(event, Err(RecvError::Closed)) {
                    break;
                }
                index.refresh();
            }
        });
    }

    async fn recover_all(&self) {
        let repos = match self.repos.list().await {
            Ok(repos) => repos,
            Err(e) => {
                curia::warn!("could not list the repos for a lost rename", { "error": e.to_string() });
                return;
            }
        };
        for repo in repos {
            if let Err(e) = self.rewriter().recover(&repo.id).await {
                curia::warn!("could not finish a rename", {
                    "repo_id": repo.id.as_str(),
                    "error": e.to_string(),
                });
            }
        }
    }

    // The index that search and graph read too.
    pub fn index(&self) -> Arc<IndexKeeper> {
        self.index.clone()
    }

    pub fn rewriter(&self) -> LinkRewriter {
        LinkRewriter::new(
            self.index.clone(),
            self.repos.clone(),
            self.files.clone(),
            self.events.clone(),
            self.storage.clone(),
            self.journal.clone(),
            self.read_notes.clone(),
        )
    }

    // Waits for the first build of the index.
    pub async fn note_links(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<NoteLinks, anyhow::Error> {
        // An outside place has no index, so the links are read from the text of the file.
        if OutsideBoard::is_outside(repo_id) {
            let text = self.files.open(repo_id, path.clone()).await?.text;
            return OutsideLinks::new(self.repos.clone(), self.index.clone())
                .note_links(repo_id, path, &text)
                .await;
        }
        let note = path.to_string();
        self.index
            .ask(repo_id, Some(&note), move |index| {
                index.links(path.as_str())
            })
            .await
    }

    pub async fn resolve(
        &self,
        repo_id: &str,
        raw: String,
        from_path: RepoPath,
    ) -> Result<ResolvedLink, anyhow::Error> {
        // An outside place has no index.
        if OutsideBoard::is_outside(repo_id) {
            return OutsideLinks::new(self.repos.clone(), self.index.clone())
                .resolve(repo_id, raw, from_path)
                .await;
        }
        let hidden = HiddenPicture::candidates(&raw, &from_path);
        let mut found = self
            .ask(repo_id, move |index| {
                index.resolve(&raw, from_path.as_str())
            })
            .await?;
        if found.path.is_none() && !hidden.is_empty() {
            let root = self.repos.root(repo_id)?;
            let id = repo_id.to_string();
            found.path =
                tokio::task::spawn_blocking(move || HiddenPicture::find(&id, root, &hidden))
                    .await??;
        }
        Ok(found)
    }

    // The shortest `[[target]]` that opens the file `to`, and no other, from the note `from`.
    pub async fn link_to(
        &self,
        repo_id: &str,
        from: RepoPath,
        to: RepoPath,
    ) -> Result<String, anyhow::Error> {
        let target = self
            .ask(repo_id, move |index| {
                let files = index.files();
                files
                    .contains(to.as_str())
                    .then(|| LinkWriter::new(files).shortest(from.as_str(), to.as_str()))
            })
            .await?
            .ok_or_else(|| anyhow::anyhow!("there is no such file to link to"))?;
        if !LinkWriter::holds(&target) {
            anyhow::bail!("a link cannot hold the name of that file");
        }
        Ok(format!("[[{target}]]"))
    }

    // Saves a file that is added to a note, and gives the link for the note.
    pub async fn add_attachment(
        &self,
        repo_id: &str,
        note: RepoPath,
        name: String,
        data_base64: String,
    ) -> Result<Attachment, anyhow::Error> {
        // The files say which names a link holds. Without an index no name is shared.
        let index = async { self.index.index_with(repo_id, None).await.ok() };
        self.files
            .add_attachment(repo_id, note, name, data_base64, index)
            .await
    }

    // Adds `[[target]]` on a line of its own at the end of the note.
    pub async fn append(
        &self,
        repo_id: &str,
        path: RepoPath,
        target: RepoPath,
    ) -> Result<Document, anyhow::Error> {
        let link = self.link_to(repo_id, path.clone(), target).await?;

        for _ in 0..Self::APPEND_TRIES {
            let document = self.files.open(repo_id, path.clone()).await?;
            if let Some(reason) = document.read_only {
                anyhow::bail!(reason);
            }
            let gap = if document.text.is_empty() || document.text.ends_with('\n') {
                ""
            } else {
                "\n"
            };
            let after = format!("{}{gap}{link}\n", document.text);
            let at = document.text.len() + gap.len();
            if !NoteParser::parse(&after)
                .iter()
                .any(|found| found.span.start == at)
            {
                anyhow::bail!("the note ends inside code or a comment, so a link would not count");
            }
            let end = document.text.encode_utf16().count() as u32;
            let request = SaveRequest {
                path: path.clone(),
                base_version: document.version,
                edits: vec![TextEdit {
                    from: end,
                    to: end,
                    insert: format!("{gap}{link}\n"),
                }],
            };
            if let SaveOutcome::Saved { .. } = self.files.save(repo_id, request).await? {
                return self.files.open(repo_id, path).await;
            }
        }
        anyhow::bail!("another program keeps changing the note")
    }

    // Deletes an entry. The attachments of a note go with it, but not a file that another note
    // links to.
    pub async fn delete(&self, repo_id: &str, path: RepoPath) -> Result<TrashItem, anyhow::Error> {
        let beside = match self.unshared(repo_id, &path).await {
            Ok(beside) => beside,
            // The files stay, which loses nothing.
            Err(e) => {
                curia::warn!("the attachments of a note stay", {
                    "repo_id": repo_id,
                    "error": e.to_string(),
                });
                Vec::new()
            }
        };
        self.files.delete_with(repo_id, path, beside).await
    }

    // The files of the attachments folder of a note that no other note links to, and that no
    // other note or page names. None when one cannot be read, because it may use any of them.
    // It holds no write lock.
    async fn unshared(
        &self,
        repo_id: &str,
        note: &RepoPath,
    ) -> Result<Vec<RepoPath>, anyhow::Error> {
        let folder = NoteFolder::of(note)?;
        let root = self.repos.root(repo_id)?;
        if !FileSet::is_note(note.as_str()) || !folder.to_path(&root).is_dir() {
            return Ok(Vec::new());
        }
        let index = self.index.index_with(repo_id, None).await?;
        let note = note.to_string();
        let root = root.clone();
        tokio::task::spawn_blocking(move || {
            let mut free: BTreeSet<String> =
                index.files().within(folder.as_str()).into_iter().collect();
            let resolver = LinkResolver::new(index.files());
            for links in index.all_links() {
                for (from, StoredLink { link, .. }) in &links {
                    if *from != note {
                        let found = resolver.resolve(from, link);
                        for path in found.path.iter().chain(&found.choices) {
                            free.remove(path);
                        }
                    }
                }
            }
            if index.failed() || !index.skipped().is_empty() {
                anyhow::bail!("not every note could be read");
            }
            // The parser does not read every form of an address, so the text counts too.
            // The notes first, so a large page is read only while a file is still free.
            let notes = index.files().paths().filter(|path| FileSet::is_note(path));
            let pages = index
                .files()
                .paths()
                .filter(|path| TreeBuilder::kind(FileSet::name_of(path)) == EntryKind::Artifact);
            for other in notes.chain(pages).filter(|other| *other != note) {
                if free.is_empty() {
                    break;
                }
                let bytes = FileRetry::read(&root.join(other)).map_err(FileRetry::explain)?;
                let Some(source) = SourceText::decode(&bytes) else {
                    anyhow::bail!("not every note or page could be read");
                };
                let mut text = source.text();
                if FileSet::is_note(other) {
                    text = OtherLinks::new(&resolver).blank(other, &text, &free);
                }
                let text = NamedText::new(&text);
                free.retain(|path| !text.names(FileSet::name_of(path)));
            }
            free.iter().map(|path| Ok(RepoPath::new(path)?)).collect()
        })
        .await?
    }

    pub async fn rename_preview(
        &self,
        repo_id: &str,
        from: RepoPath,
        to: RepoPath,
    ) -> Result<RenamePreview, anyhow::Error> {
        Ok(self.rewriter().plan(repo_id, from, to).await?.preview())
    }

    pub async fn rename(
        &self,
        repo_id: &str,
        from: RepoPath,
        to: RepoPath,
        accepted_unread: Vec<RepoPath>,
    ) -> Result<RenamePreview, anyhow::Error> {
        let rewriter = self.rewriter();
        let plan = rewriter.plan(repo_id, from, to).await?;
        let accepted: Vec<String> = accepted_unread.into_iter().map(String::from).collect();
        rewriter.apply(plan, &accepted).await
    }

    async fn ask<T: Send + 'static>(
        &self,
        repo_id: &str,
        question: impl Fn(&RepoIndex) -> T + Send + Sync + 'static,
    ) -> Result<T, anyhow::Error> {
        self.index.ask(repo_id, None, question).await
    }
}
