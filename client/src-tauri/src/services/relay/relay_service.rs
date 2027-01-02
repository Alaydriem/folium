use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use common::structs::{AppEvent, JoinOutcome, RelayState, RelayStatus, Repo, UsageEvent};
use parking_lot::Mutex;
use tauri_plugin_curia::curia;
use tokio::time::{Instant, sleep_until};
use tokio_util::sync::CancellationToken;

use super::{RelayAddress, RelayChannel, RelayError, RelayLink, RelayRun, RelayStream, RelayTimes};
use crate::credentials::TokenStore;
use crate::events::EventBus;
use crate::services::repos::RepoService;
use crate::services::sync::SyncEngine;

// The optional sync server: joining it, leaving it, and the connection to it. While the person
// set no address it runs no task and sends nothing.
pub struct RelayService {
    pub(super) repos: Arc<RepoService>,
    pub(super) sync: Arc<SyncEngine>,
    tokens: Arc<TokenStore>,
    pub(super) events: EventBus,
    shutdown: CancellationToken,
    pub(super) times: RelayTimes,
    status: Mutex<RelayStatus>,
    // One start, stop, join or leave at a time.
    link: tokio::sync::Mutex<Option<RelayLink>>,
    // False on a phone while Folium is not on the screen.
    screen: AtomicBool,
    // Counts the words about the screen, so that only the newest one is followed.
    turns: AtomicU64,
    // When the last look that the server asked for is due, for each repo.
    looks: Mutex<HashMap<String, Instant>>,
    firsts: Mutex<HashMap<PathBuf, String>>,
}

impl RelayService {
    // The name of the key in the key store. No repo id has this form.
    const KEY: &'static str = "sync-server";

    pub fn new_shared(
        repos: Arc<RepoService>,
        sync: Arc<SyncEngine>,
        tokens: Arc<TokenStore>,
        events: EventBus,
        shutdown: CancellationToken,
        times: RelayTimes,
    ) -> Arc<Self> {
        Arc::new(Self {
            repos,
            sync,
            tokens,
            events,
            shutdown,
            times,
            status: Mutex::default(),
            link: tokio::sync::Mutex::new(None),
            screen: AtomicBool::new(true),
            turns: AtomicU64::new(0),
            looks: Mutex::default(),
            firsts: Mutex::default(),
        })
    }

    pub fn state(&self) -> RelayStatus {
        self.status.lock().clone()
    }

    // Connects when an address is set, Folium is on the screen and sync is not off.
    pub async fn start(self: &Arc<Self>) {
        let mut link = self.link.lock().await;
        self.connect(&mut link).await;
    }

    pub async fn stop(&self) {
        let mut link = self.link.lock().await;
        self.disconnect(&mut link).await;
    }

    // Call after the settings of the device paused or resumed all sync.
    pub async fn paused_changed(self: &Arc<Self>) {
        let mut link = self.link.lock().await;
        if self.repos.sync_paused() {
            self.disconnect(&mut link).await;
        } else {
            self.connect(&mut link).await;
        }
    }

    // A phone is connected only while Folium is on the screen. What it still sends as it leaves
    // is sent and rung first. The word is kept at the call, so the order of the tasks that
    // follow it does not count.
    pub fn screen(self: &Arc<Self>, on: bool) -> impl Future<Output = ()> + Send + 'static {
        self.screen.store(on, Ordering::SeqCst);
        let turn = self.turns.fetch_add(1, Ordering::SeqCst) + 1;
        let service = self.clone();
        async move {
            if !on {
                service.sync.leave_sent().await;
            }
            let mut link = service.link.lock().await;
            if service.turns.load(Ordering::SeqCst) != turn {
                return;
            }
            if on {
                service.connect(&mut link).await;
            } else if let Some(link) = &*link {
                // It ends by itself once it rang, and nothing waits for that here.
                link.closing.cancel();
            }
        }
    }

    // This device sent something of the repo, so the others can be told.
    pub fn ring(&self, repo_id: &str) {
        self.sync.mark_pushed(repo_id);
    }

    pub async fn join(self: &Arc<Self>, address: &str, code: &str) -> Result<(), anyhow::Error> {
        let address = match RelayAddress::check(address) {
            Ok(address) => address,
            Err(e) => {
                self.tell_join(JoinOutcome::BadAddress);
                return Err(e);
            }
        };
        let joined = self.join_checked(address, code).await;
        self.tell_join(match &joined {
            Ok(()) => JoinOutcome::Worked,
            Err(e) => e
                .downcast_ref::<RelayError>()
                .map_or(JoinOutcome::Other, RelayError::outcome),
        });
        joined
    }

    fn tell_join(&self, outcome: JoinOutcome) {
        self.events
            .publish(AppEvent::Usage(UsageEvent::SyncServerJoined { outcome }));
    }

    async fn join_checked(
        self: &Arc<Self>,
        address: String,
        code: &str,
    ) -> Result<(), anyhow::Error> {
        let mut link = self.link.lock().await;
        let key = self.stream(&address)?.join(code.trim()).await?;
        self.disconnect(&mut link).await;
        // The key is kept with its address, so that it never goes to another server.
        self.tokens.set(Self::KEY, &format!("{address}\n{key}"))?;
        let mut settings = self.repos.app_settings().await?;
        settings.relay_address = Some(address);
        self.repos.set_app_settings(settings).await?;
        // What was sent before is found by the look of the other devices.
        self.sync.take_pushed();
        self.connect(&mut link).await;
        Ok(())
    }

    // Forgets the server. False when it could not be told, so it still knows this device.
    pub async fn leave(&self) -> Result<bool, anyhow::Error> {
        let mut link = self.link.lock().await;
        self.disconnect(&mut link).await;
        let settings = self.repos.app_settings().await?;
        let stored = self.stored(settings.relay_address.as_deref());
        let told = match stored.ok().flatten() {
            Some((address, key)) => match self.stream(&address) {
                // A key that the server does not know is gone already.
                Ok(stream) => matches!(stream.leave(&key).await, Ok(()) | Err(RelayError::Removed)),
                Err(_) => false,
            },
            None => false,
        };
        self.tokens.delete(Self::KEY)?;
        // Read again: the server can answer late, and a switch can be turned in that time.
        let mut settings = self.repos.app_settings().await?;
        settings.relay_address = None;
        self.repos.set_app_settings(settings).await?;
        Ok(told)
    }

    // A code for one more device of this person.
    pub async fn device_code(&self) -> Result<String, anyhow::Error> {
        let settings = self.repos.app_settings().await?;
        let stored = self.stored(settings.relay_address.as_deref());
        let Some((address, key)) = stored.map_err(|_| RelayError::KeyUnread)? else {
            return Err(RelayError::NoKey.into());
        };
        Ok(self.stream(&address)?.device_code(&key).await?)
    }

    fn stream(&self, address: &str) -> Result<RelayStream, RelayError> {
        RelayStream::new(address, self.times.answer)
    }

    // The key, when it belongs to the address that is set.
    pub(super) fn stored(
        &self,
        address: Option<&str>,
    ) -> Result<Option<(String, String)>, anyhow::Error> {
        let stored = self.tokens.get(Self::KEY)?;
        Ok(stored
            .as_deref()
            .and_then(|stored| stored.split_once('\n'))
            .filter(|(of, _)| Some(*of) == address)
            .map(|(of, key)| (of.to_string(), key.to_string())))
    }

    async fn connect(self: &Arc<Self>, link: &mut Option<RelayLink>) {
        if !self.screen.load(Ordering::SeqCst) || self.shutdown.is_cancelled() {
            return;
        }
        match link {
            Some(link) if !link.closing.is_cancelled() => return,
            // One that still rings for a screen that was left.
            Some(_) => self.disconnect(link).await,
            None => {}
        }
        let Ok(settings) = self.repos.app_settings().await else {
            return;
        };
        // All sync is off, so nothing contacts a server by itself.
        if settings.sync_paused {
            return;
        }
        let Some(address) = settings.relay_address else {
            return;
        };
        let Ok(stream) = self.stream(&address) else {
            let reason = RelayError::NoAnswer.to_string();
            let join_again = false;
            self.show(RelayState::Failed { reason, join_again }, 0);
            return;
        };
        let cancel = self.shutdown.child_token();
        let closing = CancellationToken::new();
        let run = RelayRun::new(
            self.clone(),
            stream,
            address,
            cancel.clone(),
            closing.clone(),
        );
        self.show(RelayState::Connecting, 0);
        *link = Some(RelayLink {
            cancel,
            closing,
            task: tokio::spawn(run.drive()),
        });
    }

    async fn disconnect(&self, link: &mut Option<RelayLink>) {
        if let Some(link) = link.take() {
            link.cancel.cancel();
            if link.task.await.is_err() {
                curia::warn!("the connection to the sync server ended with a fault");
            }
        }
        self.show(RelayState::Off, 0);
    }

    pub(super) fn show(&self, state: RelayState, repos_left_out: u32) {
        *self.status.lock() = RelayStatus {
            state,
            repos_left_out,
        };
    }

    // One look at a repo for the server, and no two of them closer than the gap. So a server
    // that sends without end causes only so many.
    pub(super) fn look(self: &Arc<Self>, repo_id: &str) {
        let now = Instant::now();
        let due = {
            let mut looks = self.looks.lock();
            let due = match looks.get(repo_id) {
                // One waits already.
                Some(last) if *last > now => return,
                Some(last) => now.max(*last + self.times.ring_gap),
                None => now,
            };
            looks.insert(repo_id.to_string(), due);
            due
        };
        if due <= now {
            self.sync.look_now(repo_id);
            return;
        }
        let (service, repo_id) = (self.clone(), repo_id.to_string());
        tokio::spawn(async move {
            tokio::select! {
                () = service.shutdown.cancelled() => {}
                () = sleep_until(due) => service.sync.look_now(&repo_id),
            }
        });
    }

    // None for a repo with no address or no first commit: it stays on the regular looks.
    pub(super) async fn channel(&self, repo: &Repo) -> Option<String> {
        let address = self.repos.address(&repo.id).await.ok().flatten()?;
        let root = PathBuf::from(&repo.root);
        let known = self.firsts.lock().get(&root).cloned();
        let first = match known {
            Some(first) => first,
            None => {
                let folder = root.clone();
                let first =
                    tokio::task::spawn_blocking(move || RelayChannel::first_commit(&folder))
                        .await
                        .ok()??;
                self.firsts.lock().insert(root, first.clone());
                first
            }
        };
        Some(RelayChannel::of(&first, &address))
    }
}
