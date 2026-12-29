use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

use crate::services::files::ItemFile;
use crate::services::graph::LayoutFile;
use crate::services::look::LookFile;

// Merges a file of Folium by item. An item that both sides changed takes the newer side.
pub(crate) struct ItemMerge {
    pub path: &'static str,
    // The keys that hold a list of items. Another key is one value.
    lists: &'static [&'static str],
}

impl ItemMerge {
    pub const FILES: &'static [Self] = &[
        Self {
            path: LayoutFile::PATH,
            lists: &["left_out", "placed"],
        },
        Self {
            path: LookFile::PATH,
            lists: &["covers", "folders", "pins", "sets"],
        },
    ];

    pub fn is_for(path: &str) -> bool {
        Self::FILES.iter().any(|file| file.path == path)
    }

    // None when a side is not such a file; the caller then keeps both files.
    pub fn merge(
        &self,
        base: &[u8],
        mine: &[u8],
        theirs: &[u8],
        mine_is_newer: bool,
    ) -> Option<Vec<u8>> {
        let base = serde_json::from_slice::<Map<String, Value>>(base).unwrap_or_default();
        let mine: Map<String, Value> = serde_json::from_slice(mine).ok()?;
        let theirs: Map<String, Value> = serde_json::from_slice(theirs).ok()?;
        let (newer, older) = if mine_is_newer {
            (&mine, &theirs)
        } else {
            (&theirs, &mine)
        };

        let keys: BTreeSet<&String> = newer.keys().chain(older.keys()).collect();
        let mut out = BTreeMap::new();
        for key in keys {
            let (base, newer, older) = (base.get(key), newer.get(key), older.get(key));
            if self.lists.contains(&key.as_str()) {
                let items = Self::items(Self::list(base), Self::list(newer), Self::list(older));
                out.insert(key.clone(), ItemFile::list(&items).ok()?);
            } else if let Some(value) = Self::pick(base, newer, older) {
                // A key that the side that wins took out stays out.
                out.insert(key.clone(), value.to_string());
            }
        }
        Some(ItemFile::encode(out))
    }

    // The side that changed wins; if both did, the newer one.
    fn pick<'v>(
        base: Option<&Value>,
        newer: Option<&'v Value>,
        older: Option<&'v Value>,
    ) -> Option<&'v Value> {
        if newer == base { older } else { newer }
    }

    fn items(
        base: BTreeMap<String, &Value>,
        newer: BTreeMap<String, &Value>,
        older: BTreeMap<String, &Value>,
    ) -> Vec<Value> {
        let keys: BTreeSet<&String> = newer.keys().chain(older.keys()).collect();
        let of = |side: &BTreeMap<String, &Value>, key: &String| side.get(key).copied().cloned();
        keys.into_iter()
            .filter_map(|key| {
                let (base, newer, older) = (of(&base, key), of(&newer, key), of(&older, key));
                Self::pick(base.as_ref(), newer.as_ref(), older.as_ref()).cloned()
            })
            .collect()
    }

    fn list(value: Option<&Value>) -> BTreeMap<String, &Value> {
        value
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .map(|item| (ItemFile::key_of(item), item))
            .collect()
    }
}
