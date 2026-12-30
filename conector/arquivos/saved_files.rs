//! Files a mod keeps between sessions, in a folder of its own. The porter writes this file: changes to it are not kept.
//! docs/FILES.md says how to use it.
#![allow(dead_code)]
use std::{fs, io, path::{Path, PathBuf}};

const MOD_ID: &str = "@MOD_ID@";
/// The most one file can hold, the most all of them can, and how many there can be.
pub const MAX_FILE: usize = 4_000_000;
pub const MAX_TOTAL: u64 = 64_000_000;
pub const MAX_FILES: usize = 2000;

/// The mod's own folder. Nothing outside it can be named.
#[derive(Clone, Debug)]
pub struct SavedFiles {
    folder: PathBuf,
}

/// `config/<mod id>/`: what belongs to the player or to the server, whatever world is open. Both sides.
pub fn config(host: &dyn mod_api::Host) -> SavedFiles {
    SavedFiles::beside(host.config_dir())
}

/// The same folder as [`config`], for `Hooks::client_setup`.
pub fn config_at_setup(setup: &dyn mod_api::ClientSetupContext) -> SavedFiles {
    SavedFiles::beside(setup.config_dir())
}

/// `<world>/<mod id>/`: what belongs to the open world, kept in its backups. Server side; `None` with no world open.
pub fn world(host: &dyn mod_api::ServerHost) -> Option<SavedFiles> {
    host.world_dir().map(|world| SavedFiles::beside(&world))
}

impl SavedFiles {
    fn beside(parent: &Path) -> Self {
        Self { folder: parent.join(MOD_ID) }
    }

    /// The text of `name`, or `None` if it was never written.
    pub fn read(&self, name: &str) -> io::Result<Option<String>> {
        let Some(bytes) = self.read_bytes(name)? else { return Ok(None) };
        String::from_utf8(bytes).map(Some).map_err(|_| refused("the file is not text"))
    }

    pub fn read_bytes(&self, name: &str) -> io::Result<Option<Vec<u8>>> {
        let path = self.path(name)?;
        match fs::symlink_metadata(&path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
            Ok(about) if !about.is_file() => Err(refused("not a file")),
            Ok(about) if about.len() > MAX_FILE as u64 => Err(refused("the file is too large")),
            Ok(_) => fs::read(&path).map(Some),
        }
    }

    /// Replaces `name` whole: a crash in the middle leaves the old file, never half of the new one.
    pub fn write(&self, name: &str, contents: impl AsRef<[u8]>) -> io::Result<()> {
        let (path, contents) = (self.path(name)?, contents.as_ref());
        if contents.len() > MAX_FILE {
            return Err(refused("the file would be too large"));
        }
        fs::create_dir_all(&self.folder)?;
        let (mut files, mut total) = (0, contents.len() as u64);
        for entry in fs::read_dir(&self.folder)? {
            let entry = entry?;
            if entry.path() != path {
                files += 1;
                total += entry.metadata()?.len();
            }
        }
        if files >= MAX_FILES || total > MAX_TOTAL {
            return Err(refused("the mod's folder is full"));
        }
        let new = self.folder.join(format!("{name}.new"));
        fs::write(&new, contents)?;
        fs::rename(&new, &path)
    }

    /// Deletes `name`. Nothing happens if it is not there.
    pub fn remove(&self, name: &str) -> io::Result<()> {
        match fs::remove_file(self.path(name)?) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            other => other,
        }
    }

    /// The names written so far, in alphabetical order.
    pub fn names(&self) -> io::Result<Vec<String>> {
        let entries = match fs::read_dir(&self.folder) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            entries => entries?,
        };
        let mut names: Vec<String> = entries
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .filter(|name| allowed(name))
            .collect();
        names.sort();
        Ok(names)
    }

    fn path(&self, name: &str) -> io::Result<PathBuf> {
        if !allowed(name) {
            return Err(refused("a name is a-z, 0-9, _ and -, then .json, .toml, .txt or .dat"));
        }
        Ok(self.folder.join(name))
    }
}

/// One plain name: no folders, no `..`, and none of the names Windows keeps for devices.
pub fn allowed(name: &str) -> bool {
    let Some((stem, kind)) = name.split_once('.') else { return false };
    let device = matches!(stem, "con" | "prn" | "aux" | "nul")
        || (stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")));
    matches!(kind, "json" | "toml" | "txt" | "dat")
        && (1..=64).contains(&stem.len())
        && stem.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-'))
        && !device
}

fn refused(why: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, why)
}
