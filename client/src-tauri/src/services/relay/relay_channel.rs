use std::path::Path;

use git2::Repository;
use hmac::{Hmac, Mac};
use sha2::Sha256;

// The name under which the devices of one repo find each other on the sync server. Each device
// works it out by itself, so its form must stay the same between versions.
pub struct RelayChannel;

impl RelayChannel {
    const BYTES: usize = 24;

    pub fn of(first_commit: &str, repo_address: &str) -> String {
        let mut mac = Hmac::<Sha256>::new_from_slice(first_commit.as_bytes())
            .expect("HMAC takes a key of any length");
        mac.update(Self::canonical(repo_address).as_bytes());
        mac.finalize().into_bytes()[..Self::BYTES]
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }

    // The smallest id of the commits with no parent. None for a repo with no commit, and for a
    // shallow one, which does not know where its history starts.
    pub fn first_commit(root: &Path) -> Option<String> {
        let repo = Repository::open(root).ok()?;
        if repo.is_shallow() {
            return None;
        }
        let mut walk = repo.revwalk().ok()?;
        walk.push_head().ok()?;
        walk.filter_map(Result::ok)
            .filter(|id| {
                repo.find_commit(*id)
                    .is_ok_and(|commit| commit.parent_count() == 0)
            })
            .map(|id| id.to_string())
            .min()
    }

    // Host and path, so that the https and the SSH address of one repo are the same.
    fn canonical(address: &str) -> String {
        // Most hosts take a path in any case. Two repos that differ only there ring each other,
        // which costs one look.
        let address = address.trim().to_ascii_lowercase();
        let (host, path) = if let Some((scheme, rest)) = address.split_once("://") {
            let (authority, path) = rest.split_once('/').unwrap_or((rest, ""));
            let host = authority.rsplit('@').next().unwrap_or_default();
            let usual = match scheme {
                "https" => ":443",
                "http" => ":80",
                "ssh" => ":22",
                _ => ":9418",
            };
            (host.strip_suffix(usual).unwrap_or(host), path)
        } else {
            // `user@host:path`. One letter before the colon is a drive.
            match address
                .split_once(':')
                .filter(|(before, _)| before.len() > 1 && !before.contains(['/', '\\']))
            {
                Some((authority, path)) => (authority.rsplit('@').next().unwrap_or_default(), path),
                None => ("", address.as_str()),
            }
        };
        let path = path.trim_matches('/');
        let path = path
            .strip_suffix(".git")
            .unwrap_or(path)
            .trim_end_matches('/');
        format!("{host}/{path}")
    }
}
