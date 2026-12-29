use std::time::SystemTime;

use chrono::DateTime;

use crate::{Accounts, App, Invites};

// What the host types. Each command answers with the text to show.
pub struct Commands {
    accounts: Accounts,
    invites: Invites,
}

impl Commands {
    const HELP: &str = "Commands: invite, people, remove <person>";

    pub fn new(app: &App) -> Self {
        Self {
            accounts: app.accounts().clone(),
            invites: app.invites().clone(),
        }
    }

    pub fn run(&self, words: &[String], now: SystemTime) -> Result<String, anyhow::Error> {
        let words: Vec<&str> = words.iter().map(String::as_str).collect();
        match words.as_slice() {
            ["invite"] => self.invite(now),
            ["people"] => self.people(),
            ["remove", person] => self.remove(person.parse()?),
            _ => Err(anyhow::anyhow!(Self::HELP)),
        }
    }

    fn invite(&self, now: SystemTime) -> Result<String, anyhow::Error> {
        let (person, code) = self.invites.invite(now)?;
        Ok(format!(
            "Person {person}\nInvite code, for one use in the next 24 hours: {code}"
        ))
    }

    fn people(&self) -> Result<String, anyhow::Error> {
        let people = self.accounts.people()?;
        if people.is_empty() {
            return Ok("Nobody yet.".into());
        }
        let mut lines = vec!["Person  Invited     Devices".to_owned()];
        for person in people {
            let day = DateTime::from_timestamp(person.created, 0)
                .map(|time| time.date_naive().to_string())
                .unwrap_or_default();
            lines.push(format!("{:<7} {day}  {}", person.id, person.devices));
        }
        Ok(lines.join("\n"))
    }

    fn remove(&self, person: i64) -> Result<String, anyhow::Error> {
        Ok(if self.accounts.remove(person)? {
            format!("Person {person} is removed.")
        } else {
            format!("There is no person {person}.")
        })
    }
}
