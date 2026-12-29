use std::sync::Arc;
use std::time::SystemTime;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};

use crate::{Code, Device, DeviceKey, Limits, Refusal, Store};

// The codes that let a device in, each for one use and a short time.
#[derive(Clone)]
pub struct Invites {
    store: Arc<Store>,
}

impl Invites {
    pub fn new(store: Arc<Store>) -> Self {
        Self { store }
    }

    // A new person, and the code for their first device.
    pub fn invite(&self, now: SystemTime) -> Result<(i64, Code), Refusal> {
        let code = Code::new()?;
        let person = self.store.with(|connection| {
            let transaction = connection.transaction()?;
            transaction.execute(
                "INSERT INTO people (created) VALUES (?1)",
                [Store::seconds(now)],
            )?;
            let person = transaction.last_insert_rowid();
            Self::keep(&transaction, &code, person, None, now + Limits::INVITE_LIFE)?;
            transaction.commit()?;
            Ok(person)
        })?;
        Ok((person, code))
    }

    // The code for one more device. It takes the place of an open one.
    pub fn device_code(&self, device: Device, now: SystemTime) -> Result<Code, Refusal> {
        let code = Code::new()?;
        self.store.with(|connection| {
            let transaction = connection.transaction()?;
            transaction.execute("DELETE FROM codes WHERE person = ?1", [device.person])?;
            Self::keep(
                &transaction,
                &code,
                device.person,
                Some(device.id),
                now + Limits::DEVICE_CODE_LIFE,
            )?;
            transaction.commit()
        })?;
        Ok(code)
    }

    pub fn is_full(&self, person: i64) -> Result<bool, Refusal> {
        Ok(self
            .store
            .with(|connection| Self::devices(connection, person))?
            >= Limits::DEVICES)
    }

    // Changes a code for the key of a new device.
    pub fn redeem(&self, code: &Code, now: SystemTime) -> Result<DeviceKey, Refusal> {
        let key = DeviceKey::new()?;
        self.store.with(|connection| {
            // Two callers with one code wait for each other here.
            let transaction =
                connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let person: Option<i64> = transaction
                .query_row(
                    "DELETE FROM codes WHERE hash = ?1 AND expires > ?2 RETURNING person",
                    params![code.hash(), Store::seconds(now)],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(person) = person else {
                return Ok(Err(Refusal::Forbidden));
            };
            if Self::devices(&transaction, person)? >= Limits::DEVICES {
                return Ok(Err(Refusal::Full));
            }
            transaction.execute(
                "INSERT INTO devices (person, key_hash) VALUES (?1, ?2)",
                params![person, DeviceKey::hash_of(key.as_str())],
            )?;
            transaction.commit()?;
            Ok(Ok(()))
        })??;
        Ok(key)
    }

    fn devices(connection: &Connection, person: i64) -> rusqlite::Result<i64> {
        connection.query_row(
            "SELECT COUNT(*) FROM devices WHERE person = ?1",
            [person],
            |row| row.get(0),
        )
    }

    fn keep(
        connection: &Connection,
        code: &Code,
        person: i64,
        device: Option<i64>,
        expires: SystemTime,
    ) -> rusqlite::Result<()> {
        connection.execute(
            "INSERT INTO codes (hash, person, expires, device) VALUES (?1, ?2, ?3, ?4)",
            params![code.hash(), person, Store::seconds(expires), device],
        )?;
        Ok(())
    }
}
