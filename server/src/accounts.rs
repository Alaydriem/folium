use std::sync::Arc;
use std::time::SystemTime;

use axum::http::{HeaderMap, header};
use rusqlite::OptionalExtension;

use crate::{Device, DeviceKey, Person, Refusal, Store};

// Who is in, and who goes out again.
#[derive(Clone)]
pub struct Accounts {
    store: Arc<Store>,
}

impl Accounts {
    pub fn new(store: Arc<Store>) -> Self {
        Self { store }
    }

    pub fn authenticate(&self, headers: &HeaderMap) -> Result<Device, Refusal> {
        let key = headers
            .get(header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .ok_or(Refusal::Unauthorized)?;
        let hash = DeviceKey::hash_of(key);
        let found = self.store.with(|connection| {
            connection
                .query_row(
                    "SELECT id, person FROM devices WHERE key_hash = ?1",
                    [hash],
                    |row| {
                        Ok(Device {
                            id: row.get(0)?,
                            person: row.get(1)?,
                        })
                    },
                )
                .optional()
        })?;
        found.ok_or(Refusal::Unauthorized)
    }

    pub fn has(&self, device: Device) -> Result<bool, Refusal> {
        Ok(self.store.with(|connection| {
            connection.query_row(
                "SELECT EXISTS (SELECT 1 FROM devices WHERE id = ?1)",
                [device.id],
                |row| row.get(0),
            )
        })?)
    }

    pub fn has_person(&self, person: i64) -> Result<bool, Refusal> {
        Ok(self.store.with(|connection| {
            connection.query_row(
                "SELECT EXISTS (SELECT 1 FROM people WHERE id = ?1)",
                [person],
                |row| row.get(0),
            )
        })?)
    }

    // The device goes out, and the person with it when it was the last one.
    pub fn leave(&self, device: Device) -> Result<(), Refusal> {
        self.store.with(|connection| {
            connection.execute("DELETE FROM devices WHERE id = ?1", [device.id])?;
            connection.execute(
                "DELETE FROM people WHERE id = ?1
                 AND NOT EXISTS (SELECT 1 FROM devices WHERE person = ?1)",
                [device.person],
            )
        })?;
        Ok(())
    }

    // Takes a person off with all devices and codes. False when there is no such person.
    pub fn remove(&self, person: i64) -> Result<bool, Refusal> {
        let removed = self
            .store
            .with(|connection| connection.execute("DELETE FROM people WHERE id = ?1", [person]))?;
        Ok(removed > 0)
    }

    pub fn people(&self) -> Result<Vec<Person>, Refusal> {
        let now = Store::seconds(SystemTime::now());
        Ok(self.store.with(|connection| {
            // An invite that nobody used in time leaves nobody behind.
            connection.execute("DELETE FROM codes WHERE expires <= ?1", [now])?;
            connection.execute(
                "DELETE FROM people WHERE NOT EXISTS (SELECT 1 FROM devices WHERE person = people.id)
                 AND NOT EXISTS (SELECT 1 FROM codes WHERE person = people.id)",
                [],
            )?;
            let mut statement = connection.prepare(
                "SELECT people.id, people.created, COUNT(devices.id)
                 FROM people LEFT JOIN devices ON devices.person = people.id
                 GROUP BY people.id ORDER BY people.id",
            )?;
            let rows = statement.query_map([], |row| {
                Ok(Person {
                    id: row.get(0)?,
                    created: row.get(1)?,
                    devices: row.get(2)?,
                })
            })?;
            rows.collect()
        })?)
    }
}
