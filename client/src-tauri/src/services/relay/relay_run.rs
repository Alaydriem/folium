use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use common::structs::{AppEvent, RelayState};
use reqwest::Response;
use tauri_plugin_curia::curia;
use tokio::sync::broadcast::{Receiver, error::RecvError};
use tokio::time::{Instant, sleep_until};
use tokio_util::sync::CancellationToken;

use super::{RelayEnd, RelayError, RelayListed, RelayService, RelayStream};

// The connection to the sync server for as long as it is wanted.
pub(crate) struct RelayRun {
    service: Arc<RelayService>,
    stream: RelayStream,
    address: String,
    key: String,
    // Ends everything at once.
    cancel: CancellationToken,
    // Ends after the rings that wait.
    closing: CancellationToken,
    events: Receiver<AppEvent>,
    // The repos that sent something which the others were not told of.
    unrung: HashSet<String>,
    // For a channel whose ring failed: not before this, and whether the server refused it.
    failed: HashMap<String, (Instant, bool)>,
    // No ring before this, because the server did not answer one.
    held: Option<Instant>,
    // When the rings that wait are tried again.
    again: Option<Instant>,
    // The repos whose light looks are slow.
    slowed: HashSet<String>,
}

impl RelayRun {
    const CHANNELS: usize = 100;
    const LINE: usize = 1024;
    // An honest server sends a sign of life twice a minute, and one ring for each channel.
    const LINES: u32 = 240;
    const MINUTE: Duration = Duration::from_secs(60);

    pub fn new(
        service: Arc<RelayService>,
        stream: RelayStream,
        address: String,
        cancel: CancellationToken,
        closing: CancellationToken,
    ) -> Self {
        let events = service.events.subscribe();
        Self {
            service,
            stream,
            address,
            key: String::new(),
            cancel,
            closing,
            events,
            unrung: HashSet::new(),
            failed: HashMap::new(),
            held: None,
            again: None,
            slowed: HashSet::new(),
        }
    }

    pub async fn drive(mut self) {
        let mut failures = 0;
        while !self.cancel.is_cancelled() && !self.closing.is_cancelled() {
            let listed = self.listed().await;
            self.keep_usual_but(&listed);
            self.service.show(RelayState::Connecting, listed.left_out);
            let answer = match self.read_key() {
                Ok(()) => {
                    let channels = listed.channels();
                    tokio::select! {
                        () = self.cancel.cancelled() => break,
                        () = self.closing.cancelled() => break,
                        answer = self.stream.listen(&self.key, &channels) => answer,
                    }
                }
                Err(e) => Err(e),
            };
            let failed = match answer {
                Ok(answer) => {
                    let since = Instant::now();
                    match self.listen_on(answer, &listed).await {
                        RelayEnd::Unwanted => break,
                        RelayEnd::Changed => {
                            failures = 0;
                            continue;
                        }
                        RelayEnd::Removed => RelayError::Removed,
                        RelayEnd::Lost => {
                            if since.elapsed() >= self.service.times.steady {
                                failures = 0;
                            }
                            RelayError::NoAnswer
                        }
                    }
                }
                Err(e) => e,
            };
            self.release();
            curia::info!("no connection to the sync server", { "kind": format!("{failed:?}") });
            // A key that the server does not know stays unknown, and a missing one missing.
            let join_again = matches!(failed, RelayError::Removed | RelayError::NoKey);
            self.service.show(
                RelayState::Failed {
                    reason: failed.to_string(),
                    join_again,
                },
                listed.left_out,
            );
            if join_again {
                self.hand_back();
                return;
            }
            let wait = self.service.times.wait(failures);
            failures = failures.saturating_add(1);
            if !self.pause(wait).await {
                break;
            }
        }
        self.release();
        self.hand_back();
        if self.closing.is_cancelled() {
            self.service.show(RelayState::Off, 0);
        }
    }

    fn read_key(&mut self) -> Result<(), RelayError> {
        match self.service.stored(Some(&self.address)) {
            Ok(Some((_, key))) => {
                self.key = key;
                Ok(())
            }
            Ok(None) => Err(RelayError::NoKey),
            Err(e) => {
                curia::warn!("the key of the sync server could not be read", {
                    "error": e.to_string(),
                });
                Err(RelayError::KeyUnread)
            }
        }
    }

    // What still waits goes to the next connection.
    fn hand_back(&mut self) {
        for repo_id in self.unrung.drain() {
            self.service.sync.mark_pushed(&repo_id);
        }
    }

    // False when the connection is not wanted any more.
    async fn pause(&mut self, wait: Duration) -> bool {
        let end = Instant::now() + wait;
        loop {
            tokio::select! {
                () = self.cancel.cancelled() => return false,
                () = self.closing.cancelled() => return false,
                () = sleep_until(end) => return true,
                event = self.events.recv() => match event {
                    // A computer that slept does not wait out the rest.
                    Ok(AppEvent::Resumed) => return true,
                    Err(RecvError::Closed) => return false,
                    _ => {}
                },
            }
        }
    }

    async fn listen_on(&mut self, mut answer: Response, listed: &RelayListed) -> RelayEnd {
        self.service.show(RelayState::Connected, listed.left_out);
        curia::info!("connected to the sync server", { "count": listed.repos.len() });
        // What was new while there was no connection is found by one look at each repo.
        for (repo_id, _) in &listed.repos {
            self.service.sync.slow_looks(repo_id, true);
            self.slowed.insert(repo_id.clone());
            self.service.look(repo_id);
        }
        // What was refused with no open stream goes at once.
        self.failed.retain(|_, (_, refused)| !*refused);
        self.held = None;
        if self.ring(listed).await == Err(RelayError::Removed) {
            return RelayEnd::Removed;
        }
        let mut line = Vec::new();
        let mut heard = Instant::now();
        let (mut minute, mut lines) = (heard, 0);
        loop {
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => return RelayEnd::Unwanted,
                () = self.closing.cancelled() => {
                    let _ = self.ring(listed).await;
                    return RelayEnd::Unwanted;
                }
                () = sleep_until(heard + self.service.times.silence) => return RelayEnd::Lost,
                () = self.service.sync.pushed() => {
                    // A repo with its first commit has a channel from now on.
                    if self.listed().await != *listed {
                        return RelayEnd::Changed;
                    }
                    if self.ring(listed).await == Err(RelayError::Removed) {
                        return RelayEnd::Removed;
                    }
                }
                () = sleep_until(self.again.unwrap_or(heard)), if self.again.is_some() => {
                    if self.ring(listed).await == Err(RelayError::Removed) {
                        return RelayEnd::Removed;
                    }
                }
                event = self.events.recv() => match event {
                    Ok(AppEvent::RepoAdded { .. }
                        | AppEvent::RepoUpdated { .. }
                        | AppEvent::RepoRemoved { .. })
                    | Err(RecvError::Lagged(_)) => {
                        if self.listed().await != *listed {
                            return RelayEnd::Changed;
                        }
                    }
                    Err(RecvError::Closed) => return RelayEnd::Unwanted,
                    Ok(_) => {}
                },
                chunk = answer.chunk() => {
                    let Ok(Some(chunk)) = chunk else {
                        return RelayEnd::Lost;
                    };
                    for byte in chunk {
                        if byte != b'\n' {
                            if line.len() == Self::LINE {
                                return RelayEnd::Lost;
                            }
                            line.push(byte);
                            continue;
                        }
                        // Only a whole line is a sign of life.
                        heard = Instant::now();
                        if minute.elapsed() >= Self::MINUTE {
                            (minute, lines) = (heard, 0);
                        }
                        lines += 1;
                        if lines > Self::LINES {
                            return RelayEnd::Lost;
                        }
                        self.rung(&line, listed);
                        line.clear();
                    }
                }
            }
        }
    }

    // A ring asks for a look at its own repo, and nothing else. Any other line is a sign of life.
    fn rung(&self, line: &[u8], listed: &RelayListed) {
        for (repo_id, channel) in &listed.repos {
            if channel.as_bytes() == line {
                self.service.look(repo_id);
            }
        }
    }

    // Tells the other devices of each repo that sent something. What fails waits, and the first
    // ring with no answer ends the round.
    async fn ring(&mut self, listed: &RelayListed) -> Result<(), RelayError> {
        self.unrung.extend(self.service.sync.take_pushed());
        self.unrung.retain(|id| listed.channel(id).is_some());
        let retry = self.service.times.ring_retry;
        let waiting: Vec<String> = self.unrung.iter().cloned().collect();
        for repo_id in waiting {
            let now = Instant::now();
            if self.held.is_some_and(|until| until > now) {
                break;
            }
            let Some(channel) = listed.channel(&repo_id) else {
                continue;
            };
            if self
                .failed
                .get(channel)
                .is_some_and(|(until, _)| *until > now)
            {
                continue;
            }
            let answer = tokio::select! {
                biased;
                () = self.cancel.cancelled() => return Ok(()),
                answer = self.stream.ring(&self.key, channel) => answer,
            };
            match answer {
                Ok(()) => {
                    self.unrung.remove(&repo_id);
                    self.failed.remove(channel);
                }
                Err(RelayError::Removed) => return Err(RelayError::Removed),
                Err(e) => {
                    curia::info!("a ring did not go out", {
                        "repo_id": repo_id,
                        "kind": format!("{e:?}"),
                    });
                    let until = Instant::now() + retry;
                    let refused = e == RelayError::Forbidden;
                    self.failed.insert(channel.to_string(), (until, refused));
                    if e == RelayError::NoAnswer {
                        self.held = Some(until);
                    }
                }
            }
        }
        let now = Instant::now();
        self.again = self
            .unrung
            .iter()
            .filter_map(|id| listed.channel(id))
            .map(|channel| {
                let own = self.failed.get(channel).map(|(until, _)| *until);
                own.into_iter()
                    .chain(self.held)
                    .max()
                    .filter(|until| *until > now)
                    .unwrap_or(now + retry)
            })
            .min();
        Ok(())
    }

    // The usual looks come back, with one look at once.
    fn release(&mut self) {
        for repo_id in self.slowed.drain() {
            self.service.sync.slow_looks(&repo_id, false);
            self.service.look(&repo_id);
        }
    }

    // A repo that left the list gets its usual looks.
    fn keep_usual_but(&mut self, listed: &RelayListed) {
        let gone: Vec<String> = self
            .slowed
            .iter()
            .filter(|id| listed.channel(id).is_none())
            .cloned()
            .collect();
        for repo_id in gone {
            self.slowed.remove(&repo_id);
            self.service.sync.slow_looks(&repo_id, false);
        }
    }
    // The first repos with sync, up to what the server takes.
    async fn listed(&self) -> RelayListed {
        let mut listed = RelayListed {
            repos: Vec::new(),
            left_out: 0,
        };
        let mut channels = HashSet::new();
        for repo in self.service.repos.list().await.unwrap_or_default() {
            if !repo.settings.sync_on || repo.missing {
                continue;
            }
            let Some(channel) = self.service.channel(&repo).await else {
                continue;
            };
            if !channels.contains(&channel) && channels.len() == Self::CHANNELS {
                listed.left_out += 1;
                continue;
            }
            channels.insert(channel.clone());
            listed.repos.push((repo.id, channel));
        }
        listed
    }
}
