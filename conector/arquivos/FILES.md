# Saving files

Use this when the original keeps something between sessions: a config file, a list, data about the world. `std::fs` is not available; `src/saved_files.rs` does it, in a folder that is only for this mod. That file is ready and cannot be changed.

Add `mod saved_files;` to `src/lib.rs`. Then:

| Where | How | What belongs there |
|---|---|---|
| `config/<mod id>/` | `saved_files::config(host)` | choices of the player or of the server owner, whatever world is open |
| `config/<mod id>/`, in the `client_setup` hook | `saved_files::config_at_setup(host)` | the same folder, read once at the start |
| `<world>/<mod id>/` | `saved_files::world(host)`, server side, `None` with no world open | data of one world: it goes in the world's backups and stays out of other worlds |

```rust
use mod_api::serde_json::{self, json, Value};

let files = saved_files::config(host);
if let Some(text) = files.read("settings.json")? {          // None if it was never written
    let settings: Value = serde_json::from_str(&text)?;
}
files.write("settings.json", json!({ "speed": 2 }).to_string())?;
```

- `read_bytes`, `remove` and `names` also exist. Every call returns an `io::Result`: on an error use the default values and log it, never `unwrap`.
- **Names** are one plain file, no folders: `a-z`, `0-9`, `_` and `-`, up to 64, then `.json`, `.toml`, `.txt` or `.dat`. For one file per player use the UUID: `format!("{player:032x}.json")`.
- **Limits:** 4 MB a file, 64 MB and 2,000 files in the folder.
- **A file that does not parse** may have been edited by hand: use the defaults and do not write over it until the player changes something.

## When to read and write

Files are slow. Never read or write in a tick or a frame hook: keep the data in a `static STATE: Mutex<State>`.

- **World data:** read in `server_started`. Write in `world_saved`, which runs on every autosave and when the world closes, and only if something changed. Clear the state in `server_stopped`, so the next world starts clean.
- **Player choices on the client:** read in `client_setup`. Write when the player changes one.

A choice the player makes in a menu is better as a mod setting, which the game saves and shows in Options > Mods (look up "setting"). Use a file for what does not fit there.
