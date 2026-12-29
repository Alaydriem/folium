use std::convert::Infallible;

use axum::body::{Body, Bytes};
use futures_util::stream;
use tokio::sync::mpsc;
use tokio::time::interval;

use super::Subscription;
use crate::net::Link;
use crate::{Accounts, Limits};

// The lines of one stream: a channel name for each ring, and "." as a sign of life.
pub struct RingStream {
    subscription: Subscription,
    accounts: Accounts,
    lines: mpsc::Sender<Bytes>,
    link: Option<Link>,
}

impl RingStream {
    pub fn open(subscription: Subscription, accounts: Accounts, link: Option<Link>) -> Body {
        let (lines, receiver) = mpsc::channel(Limits::QUEUE);
        let feed = Self {
            subscription,
            accounts,
            lines,
            link,
        };
        tokio::spawn(feed.run());
        Body::from_stream(stream::unfold(receiver, |mut receiver| async move {
            let line = receiver.recv().await?;
            Some((Ok::<_, Infallible>(line), receiver))
        }))
    }

    // Ends when the device goes, is taken off, opens a new stream or reads too slowly.
    async fn run(mut self) {
        // A caller that is gone needs nothing. In every other case the socket is closed
        // too, so that an old or unread stream does not stay on it.
        if self.feed().await
            && let Some(link) = &self.link
        {
            link.close();
        }
    }

    // False when the caller is gone.
    async fn feed(&mut self) -> bool {
        let mut life = interval(Limits::SIGN_OF_LIFE);
        let mut check = interval(Limits::ACCOUNT_CHECK);
        loop {
            let line = tokio::select! {
                biased;
                () = self.subscription.stop.cancelled() => return true,
                () = self.lines.closed() => return false,
                _ = check.tick() => {
                    if !self.is_still_in() {
                        return true;
                    }
                    continue;
                }
                _ = life.tick() => Bytes::from_static(b".\n"),
                ring = self.subscription.rings.recv() => {
                    let Ok(ring) = ring else {
                        return true;
                    };
                    if ring.except == Some(self.subscription.device.id)
                        || !self.subscription.channels.contains(&ring.channel)
                    {
                        continue;
                    }
                    if !self.is_still_in() {
                        return true;
                    }
                    Bytes::from(format!("{}\n", ring.channel.as_str()))
                }
            };
            // Never waits for a reader: a full queue ends the stream.
            if self.lines.try_send(line).is_err() {
                return true;
            }
        }
    }

    fn is_still_in(&self) -> bool {
        self.accounts.has(self.subscription.device).unwrap_or(false)
    }
}
