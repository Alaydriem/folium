use std::path::Path;
use std::sync::Arc;

use axum::Router;
use axum::middleware::from_fn_with_state;
use axum::routing::{delete, post};
use tokio::net::TcpListener;

use crate::api::{DeviceCodeRoute, JoinRoute, LeaveRoute, ListenRoute, RingRoute};
use crate::channels::ChannelHub;
use crate::net::{Bounds, HttpServer};
use crate::{Accounts, Door, Invites, RequestGuard, Store};

// The parts of the server, shared by all requests.
#[derive(Clone)]
pub struct App {
    accounts: Accounts,
    invites: Invites,
    channels: ChannelHub,
    door: Arc<Door>,
    behind_proxy: bool,
    bounds: Bounds,
}

impl App {
    pub fn open(data: &Path, behind_proxy: bool) -> Result<Self, anyhow::Error> {
        Self::open_within(data, behind_proxy, Bounds::default())
    }

    pub fn open_within(
        data: &Path,
        behind_proxy: bool,
        bounds: Bounds,
    ) -> Result<Self, anyhow::Error> {
        let store = Arc::new(Store::new(data)?);
        let accounts = Accounts::new(store.clone());
        Ok(Self {
            channels: ChannelHub::new(accounts.clone()),
            accounts,
            invites: Invites::new(store),
            door: Arc::new(Door::new()),
            behind_proxy,
            bounds,
        })
    }

    pub fn accounts(&self) -> &Accounts {
        &self.accounts
    }

    pub fn invites(&self) -> &Invites {
        &self.invites
    }

    pub(crate) fn channels(&self) -> &ChannelHub {
        &self.channels
    }

    pub(crate) fn door(&self) -> &Door {
        &self.door
    }

    pub(crate) fn behind_proxy(&self) -> bool {
        self.behind_proxy
    }

    pub fn router(&self) -> Router {
        Router::new()
            .route("/join", post(JoinRoute::answer))
            .route("/device-code", post(DeviceCodeRoute::answer))
            .route("/listen", post(ListenRoute::answer))
            .route("/ring/{channel}", post(RingRoute::answer))
            .route("/me", delete(LeaveRoute::answer))
            .layer(from_fn_with_state(
                self.bounds.body_wait,
                RequestGuard::check,
            ))
            .with_state(self.clone())
    }

    pub async fn serve(&self, listener: TcpListener) -> std::io::Result<()> {
        HttpServer::new(self.router(), self.bounds, self.behind_proxy)
            .run(listener)
            .await
    }
}
