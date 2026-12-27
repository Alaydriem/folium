use std::collections::BTreeMap;

use common::structs::{GraphLayout, GraphLayoutChange, PlacedNode, RepoPath};
use serde_json::{Map, Value};

use super::DecodedLayout;
use crate::services::files::{ItemFile, OpenRepo};

// The placed notes and left-out folders of a repo. The caller holds the write lock of the repo.
pub struct LayoutFile {
    file: ItemFile,
}

impl LayoutFile {
    pub const PATH: &'static str = ".folium/graph.json";

    pub fn new(repo: OpenRepo) -> Self {
        Self {
            file: ItemFile::new(repo, Self::PATH),
        }
    }

    // The bool tells whether a copy of a damaged file was made.
    pub fn read(&self) -> Result<(GraphLayout, bool), anyhow::Error> {
        let Some(bytes) = self.file.read()? else {
            return Ok((GraphLayout::default(), false));
        };
        if let Some(decoded) = Self::decode(&bytes) {
            return Ok((decoded.layout, false));
        }
        let (copy, made) = self.file.keep(&bytes)?;
        let layout = GraphLayout {
            damaged_copy: Some(copy.to_string()),
            ..GraphLayout::default()
        };
        Ok((layout, made))
    }

    // Puts what the operator did into the file as it is now, and gives the paths that it wrote.
    // A damaged file, or one with an item that cannot be read, is copied before it is replaced.
    pub fn change(&self, change: GraphLayoutChange) -> Result<Vec<String>, anyhow::Error> {
        let mut wrote = Vec::new();
        let old = self.file.read()?;
        let decoded = old.as_deref().and_then(Self::decode);
        if let Some(old) = old.as_deref()
            && decoded.as_ref().is_none_or(|decoded| decoded.lossy)
        {
            let (copy, made) = self.file.keep(old)?;
            if made {
                wrote.push(copy.to_string());
            }
        }
        let mut decoded = decoded.unwrap_or_default();
        let layout = &mut decoded.layout;
        layout.placed.retain(|node| {
            !change.released.contains(&node.path)
                && !change.placed.iter().any(|new| new.path == node.path)
        });
        layout.placed.extend(change.placed);
        layout.left_out.extend(change.left_out);
        layout
            .left_out
            .retain(|folder| !change.shown.contains(folder));
        if self.file.save(old.as_deref(), &Self::encode(decoded)?)? {
            wrote.push(Self::PATH.to_string());
        }
        Ok(wrote)
    }

    // Takes the places and left-out folders of a moved file or folder along. True when it wrote. A
    // damaged file stays as it is.
    pub fn moved(&self, from: &RepoPath, to: &RepoPath) -> Result<bool, anyhow::Error> {
        let Some(old) = self.file.read()? else {
            return Ok(false);
        };
        let Some(mut decoded) = Self::decode(&old) else {
            self.file.warn_damaged();
            return Ok(false);
        };
        let layout = &mut decoded.layout;
        let moves = |path: &str| ItemFile::below(path, from).is_some();
        if !layout.placed.iter().any(|node| moves(&node.path))
            && !layout.left_out.iter().any(|folder| moves(folder))
        {
            return Ok(false);
        }
        // What the file still says about the new place is about something that is gone.
        layout
            .placed
            .retain(|node| moves(&node.path) || ItemFile::below(&node.path, to).is_none());
        let paths = layout.placed.iter_mut().map(|node| &mut node.path);
        for path in paths.chain(layout.left_out.iter_mut()) {
            if let Some(rest) = ItemFile::below(path, from) {
                *path = format!("{to}{rest}");
            }
        }
        if decoded.lossy {
            self.file.keep(&old)?;
        }
        self.file.save(Some(&old), &Self::encode(decoded)?)
    }

    // None for bytes that are not a layout. An item that cannot be read is left out, and a key that
    // this version does not know is kept.
    fn decode(bytes: &[u8]) -> Option<DecodedLayout> {
        let mut file: Map<String, Value> = serde_json::from_slice(bytes).ok()?;
        let mut list = |key: &str| match file.remove(key) {
            Some(Value::Array(items)) => Some(items),
            Some(_) => None,
            None => Some(Vec::new()),
        };
        let placed_items = list("placed")?;
        let left_out_items = list("left_out")?;
        let count = placed_items.len() + left_out_items.len();
        let placed: Vec<PlacedNode> = placed_items
            .into_iter()
            .filter_map(|item| serde_json::from_value(item).ok())
            .collect();
        let left_out: Vec<String> = left_out_items
            .into_iter()
            .filter_map(|item| serde_json::from_value(item).ok())
            .collect();
        Some(DecodedLayout {
            lossy: placed.len() + left_out.len() < count,
            layout: GraphLayout {
                placed,
                left_out,
                damaged_copy: None,
            },
            other: file.into_iter().collect(),
        })
    }

    fn encode(decoded: DecodedLayout) -> Result<Vec<u8>, anyhow::Error> {
        let mut placed: Vec<PlacedNode> = decoded
            .layout
            .placed
            .into_iter()
            .filter(|node| node.x.is_finite() && node.y.is_finite())
            .collect();
        placed.sort_by(|a, b| a.path.cmp(&b.path));
        placed.dedup_by(|a, b| a.path == b.path);
        let mut left_out = decoded.layout.left_out;
        left_out.sort();
        left_out.dedup();

        let mut keys: BTreeMap<String, String> = decoded
            .other
            .into_iter()
            .map(|(key, value)| (key, value.to_string()))
            .collect();
        keys.insert("left_out".to_string(), ItemFile::list(&left_out)?);
        keys.insert("placed".to_string(), ItemFile::list(&placed)?);
        Ok(ItemFile::encode(keys))
    }
}
