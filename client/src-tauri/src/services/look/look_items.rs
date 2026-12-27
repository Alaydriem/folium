use std::collections::{BTreeMap, BTreeSet};

use common::structs::{FolderLook, FolderLookChange, LookData, RepoPath};
use serde::de::DeserializeOwned;
use serde_json::{Map, Value};

use crate::services::files::ItemFile;

// What a look file holds. The items stay as they were read, so that an icon, a color or a key that
// only a newer version knows is written back.
#[derive(Debug, Default)]
pub struct LookItems {
    folders: Vec<Value>,
    pins: Vec<Value>,
    covers: Vec<Value>,
    other: BTreeMap<String, Value>,
}

impl LookItems {
    // None for bytes that are not a look file.
    pub fn decode(bytes: &[u8]) -> Option<Self> {
        let mut file: Map<String, Value> = serde_json::from_slice(bytes).ok()?;
        let mut list = |key: &str| match file.remove(key) {
            Some(Value::Array(items)) => Some(items),
            Some(_) => None,
            None => Some(Vec::new()),
        };
        Some(Self {
            folders: list("folders")?,
            pins: list("pins")?,
            covers: list("covers")?,
            other: file.into_iter().collect(),
        })
    }

    pub fn encode(self) -> Result<Vec<u8>, anyhow::Error> {
        let mut keys: BTreeMap<String, String> = self
            .other
            .into_iter()
            .map(|(key, value)| (key, value.to_string()))
            .collect();
        let lists = [
            ("folders", self.folders),
            ("pins", self.pins),
            ("covers", self.covers),
        ];
        for (key, items) in lists {
            keys.insert(key.to_string(), ItemFile::list(&Self::sorted(items))?);
        }
        Ok(ItemFile::encode(keys))
    }

    // What this version knows. An item whose path leads out of the repo is left out.
    pub fn data(&self) -> LookData {
        let folders = self.folders.iter().filter_map(|item| {
            let look = FolderLook {
                icon: Self::known(item, "icon"),
                color: Self::known(item, "color"),
            };
            Some((Self::inside(ItemFile::path_of(item)?)?, look))
        });
        let pins: BTreeSet<String> = self
            .pins
            .iter()
            .filter_map(|item| Self::inside(ItemFile::path_of(item)?))
            .collect();
        let covers = self.covers.iter().filter_map(|item| {
            let cover = Self::inside(Self::cover_of(item)?)?;
            Some((Self::inside(ItemFile::path_of(item)?)?, cover))
        });
        LookData {
            folders: folders.collect(),
            pins: pins.into_iter().collect(),
            covers: covers.collect(),
        }
    }

    pub fn set_folder(&mut self, change: FolderLookChange) -> Result<(), anyhow::Error> {
        let (path, key, value) = match change {
            FolderLookChange::Icon { path, icon } => {
                (path, "icon", icon.map(serde_json::to_value).transpose()?)
            }
            FolderLookChange::Color { path, color } => {
                (path, "color", color.map(serde_json::to_value).transpose()?)
            }
        };
        Self::put(&mut self.folders, &path, key, value);
        Ok(())
    }

    pub fn set_pin(&mut self, path: &RepoPath, pinned: bool) {
        let is_it = |item: &Value| ItemFile::path_of(item) == Some(path.as_str());
        if !pinned {
            self.pins.retain(|item| !is_it(item));
        } else if !self.pins.iter().any(is_it) {
            self.pins.push(Value::from(path.as_str()));
        }
    }

    pub fn set_cover(&mut self, path: &RepoPath, cover: Option<&RepoPath>) {
        let cover = cover.map(|cover| Value::from(cover.as_str()));
        Self::put(&mut self.covers, path, "cover", cover);
    }

    // Takes the pins of an entry and of all below it away. False when there was none.
    pub fn unpin(&mut self, path: &RepoPath) -> bool {
        let before = self.pins.len();
        self.pins.retain(|item| !Self::is_below(item, path));
        self.pins.len() < before
    }

    // Takes what is said about an entry and all below it to its new path. False when there is
    // nothing about it.
    pub fn moved(&mut self, from: &RepoPath, to: &RepoPath) -> bool {
        let is_moved_cover =
            |item: &Value| Self::cover_of(item).is_some_and(|p| ItemFile::below(p, from).is_some());
        let lists = [&mut self.folders, &mut self.pins, &mut self.covers];
        let found = lists
            .iter()
            .any(|list| list.iter().any(|item| Self::is_below(item, from)));
        if !found && !lists[2].iter().any(is_moved_cover) {
            return false;
        }
        for list in lists {
            // What the file still says about the new place is about something that is gone.
            list.retain(|item| Self::is_below(item, from) || !Self::is_below(item, to));
            for item in list {
                if item.is_string() {
                    Self::move_text(item, from, to);
                }
                for key in ["path", "cover"] {
                    if let Some(text) = item.get_mut(key) {
                        Self::move_text(text, from, to);
                    }
                }
            }
        }
        true
    }

    fn move_text(text: &mut Value, from: &RepoPath, to: &RepoPath) {
        let rest = text.as_str().and_then(|path| ItemFile::below(path, from));
        if let Some(rest) = rest {
            *text = Value::from(format!("{to}{rest}"));
        }
    }

    // Sets one value of the item of a path. An item that says nothing any more goes.
    fn put(items: &mut Vec<Value>, path: &RepoPath, key: &str, value: Option<Value>) {
        let at = items
            .iter()
            .position(|item| ItemFile::path_of(item) == Some(path.as_str()));
        let mut item = match at.map(|at| items.remove(at)) {
            Some(Value::Object(item)) => item,
            _ => Map::new(),
        };
        item.insert("path".to_string(), Value::from(path.as_str()));
        match value {
            Some(value) => item.insert(key.to_string(), value),
            None => item.remove(key),
        };
        if item.len() > 1 {
            items.push(Value::Object(item));
        }
    }

    // One item for each path, in the order of the paths. An item without a path stays.
    fn sorted(items: Vec<Value>) -> Vec<Value> {
        let items: BTreeMap<String, Value> = items
            .into_iter()
            .map(|item| (ItemFile::key_of(&item), item))
            .collect();
        items.into_values().collect()
    }

    fn cover_of(item: &Value) -> Option<&str> {
        item.get("cover").and_then(Value::as_str)
    }

    fn is_below(item: &Value, entry: &RepoPath) -> bool {
        ItemFile::path_of(item).is_some_and(|path| ItemFile::below(path, entry).is_some())
    }

    fn known<T: DeserializeOwned>(item: &Value, key: &str) -> Option<T> {
        T::deserialize(item.get(key)?).ok()
    }

    fn inside(path: &str) -> Option<String> {
        RepoPath::new(path).ok().map(String::from)
    }
}
