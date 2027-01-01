use common::structs::AppEvent;
use tauri::{AppHandle, Emitter};
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::{Receiver, error::RecvError};

use crate::services::look::LookService;

// Sends the events of the bus to the page.
pub struct EventForwarder {
    handle: AppHandle,
    events: Receiver<AppEvent>,
}

impl EventForwarder {
    pub fn new(handle: AppHandle, events: Receiver<AppEvent>) -> Self {
        Self { handle, events }
    }

    pub async fn run(mut self) {
        loop {
            match self.events.recv().await {
                Ok(event) => self.forward(event),
                Err(RecvError::Lagged(count)) => {
                    curia::warn!("events were dropped before the page got them", { "count": count });
                }
                Err(RecvError::Closed) => break,
            }
        }
    }

    fn forward(&self, event: AppEvent) {
        let sent = match event {
            AppEvent::RepoChanged(changed) => {
                let look = LookService::changed_by(&changed);
                self.handle
                    .emit("repo-changed", changed)
                    .and_then(|()| match look {
                        Some(look) => self.handle.emit("look-changed", look),
                        None => Ok(()),
                    })
            }
            AppEvent::NoteMarked(marked) => self.handle.emit("note-marked", marked),
            AppEvent::SyncState(changed) => self.handle.emit("sync-state", changed),
            AppEvent::SyncTrouble(changed) => self.handle.emit("sync-trouble", changed),
            // The page reads the list again.
            AppEvent::RepoAdded { .. }
            | AppEvent::RepoUpdated { .. }
            | AppEvent::RepoRemoved { .. }
            | AppEvent::WaitingChanged => self.handle.emit("repos-changed", ()),
            AppEvent::BranchMissing(missing) => self.handle.emit("branch-missing", missing),
            AppEvent::CloneProgress(progress) => self.handle.emit("clone-progress", progress),
            AppEvent::SyncSetup(progress) => self.handle.emit("sync-setup", progress),
            AppEvent::PreviewTaken(taken) => self.handle.emit("preview-taken", taken),
            AppEvent::OpenSync => self.handle.emit("open-sync", ()),
            AppEvent::OpenLink => self.handle.emit("open-link", ()),
            AppEvent::OpenFile => self.handle.emit("open-file", ()),
            AppEvent::OutsideChanged(changed) => self.handle.emit("outside-changed", changed),
            AppEvent::Resumed | AppEvent::Left { .. } | AppEvent::Usage(_) => Ok(()),
        };
        if let Err(e) = sent {
            curia::warn!("an event did not reach the page", { "error": e.to_string() });
        }
    }
}
