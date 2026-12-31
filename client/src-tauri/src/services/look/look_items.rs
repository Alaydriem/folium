use std::collections::{BTreeMap, BTreeSet};

use common::structs::{FolderLook, FolderLookChange, LookData, RepoPath, SetLook};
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
    sets: Vec<Value>,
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
            sets: list("sets")?,
            other: file.into_iter().collect(),
        })
    }

    pub fn encode(self) -> Result<Vec<u8>, anyhow::Error> {
        let mut keys: BTreeMap<String, String> = self
            .other
            .into_iter()
            .map(|(key, value)| (key, value.to_string()))
            .collect();
        let mut lists = vec![
            ("folders", self.folders),
            ("pins", self.pins),
            ("covers", self.covers),
        ];
        // A file without a set does not gain the list.
        if !self.sets.is_empty() {
            lists.push(("sets", self.sets));
        }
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
                hidden: Self::known(item, "hidden").unwrap_or_default(),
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
        let sets = self.sets.iter().filter_map(|item| {
            let path = Self::inside(ItemFile::path_of(item)?)?;
            let cover = Self::set_cover_of(item).and_then(Self::inside);
            Some((path, SetLook { cover }))
        });
        LookData {
            folders: folders.collect(),
            pins: pins.into_iter().collect(),
            covers: covers.collect(),
            sets: sets.collect(),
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
            FolderLookChange::Hidden { path, hidden } => {
                (path, "hidden", hidden.then_some(Value::Bool(true)))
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

    pub fn mark_set(&mut self, path: &RepoPath, marked: bool) {
        let is_it = |item: &Value| ItemFile::path_of(item) == Some(path.as_str());
        if !marked {
            self.sets.retain(|item| !is_it(item));
        } else if !self.sets.iter().any(is_it) {
            let item = Map::from_iter([("path".to_string(), Value::from(path.as_str()))]);
            self.sets.push(Value::Object(item));
        }
    }

    // Only a marked folder takes a cover. The set stays when the cover goes.
    pub fn choose_set_cover(
        &mut self,
        path: &RepoPath,
        cover: Option<&RepoPath>,
    ) -> Result<(), anyhow::Error> {
        let item = self
            .sets
            .iter_mut()
            .find(|item| ItemFile::path_of(item) == Some(path.as_str()));
        match (item.and_then(Value::as_object_mut), cover) {
            (Some(item), Some(cover)) => {
                item.insert("cover".to_string(), Value::from(cover.as_str()));
            }
            (Some(item), None) => {
                item.remove("cover");
            }
            (None, Some(_)) => anyhow::bail!("the folder is not marked as a set"),
            (None, None) => {}
        }
        Ok(())
    }

    // Takes away the pins and the sets of an entry and of all below it, and each set cover that
    // was one of these files. A new folder with the name of a hidden one shows. False when there
    // was none.
    pub fn deleted(&mut self, path: &RepoPath) -> bool {
        let before = self.pins.len() + self.sets.len();
        self.pins.retain(|item| !Self::is_below(item, path));
        self.sets.retain(|item| !Self::is_below(item, path));
        let mut changed = self.pins.len() + self.sets.len() < before;
        for item in &mut self.folders {
            if Self::is_below(item, path)
                && let Some(item) = item.as_object_mut()
            {
                changed |= item.remove("hidden").is_some();
            }
        }
        // An item that holds only its path says nothing any more.
        self.folders.retain(|item| {
            !Self::is_below(item, path) || item.as_object().is_none_or(|item| item.len() > 1)
        });
        for item in self.sets.iter_mut().filter_map(Value::as_object_mut) {
            let gone = item
                .get("cover")
                .and_then(Value::as_str)
                .is_some_and(|cover| ItemFile::below(cover, path).is_some());
            if gone {
                item.remove("cover");
                changed = true;
            }
        }
        changed
    }

    // Takes what is said about an entry and all below it to its new path. False when there is
    // nothing about it.
    pub fn moved(&mut self, from: &RepoPath, to: &RepoPath) -> bool {
        let is_about = |item: &Value| {
            Self::is_below(item, from)
                || Self::cover_of(item).is_some_and(|p| ItemFile::below(p, from).is_some())
        };
        let lists = [&self.folders, &self.pins, &self.covers, &self.sets];
        if !lists.iter().any(|list| list.iter().any(is_about)) {
            return false;
        }
        for list in [&mut self.folders, &mut self.pins, &mut self.covers] {
            Self::clear_place(list, from, to);
            for item in list {
                Self::move_item(item, from, to);
            }
        }
        Self::clear_place(&mut self.sets, from, to);
        for item in &mut self.sets {
            let held = Self::set_cover_of(item).is_some();
            Self::move_item(item, from, to);
            // A cover that left the folder of its set is not its cover any more.
            if held
                && Self::set_cover_of(item).is_none()
                && let Some(item) = item.as_object_mut()
            {
                item.remove("cover");
            }
        }
        true
    }

    // What the file still says about the new place is about something that is gone.
    fn clear_place(list: &mut Vec<Value>, from: &RepoPath, to: &RepoPath) {
        list.retain(|item| Self::is_below(item, from) || !Self::is_below(item, to));
    }

    fn move_item(item: &mut Value, from: &RepoPath, to: &RepoPath) {
        if item.is_string() {
            Self::move_text(item, from, to);
        }
        for key in ["path", "cover"] {
            if let Some(text) = item.get_mut(key) {
                Self::move_text(text, from, to);
            }
        }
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

    // The cover of a set, when it is below the folder of the set.
    fn set_cover_of(item: &Value) -> Option<&str> {
        let folder = ItemFile::path_of(item)?;
        Self::cover_of(item).filter(|cover| {
            cover
                .strip_prefix(folder)
                .is_some_and(|rest| rest.starts_with('/'))
        })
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
