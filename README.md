# Starling porter

People connect this small web service to Claude, and it helps them port Java mods to Starling. It checks licences, compiles the port and gives back a `.smod`. Nothing is published to the store by itself.

## Run it on a server

**Needs:** an x86_64 server or VM (not a container) with Ubuntu 24.04+ or Debian 13+, 4 GB of RAM, 4 cores, 40 GB of free disk, and a (sub)domain. No Claude account or API key: each person uses their own Claude.

1. **Domain:** point a subdomain, such as `port.yourdomain.com`, to the server.
2. **Discord login:** at https://discord.com/developers/applications, create an application. Under OAuth2, add this redirect: `https://port.yourdomain.com/login/discord/callback`. Copy the Client ID and Client Secret.
3. **Install:** (about 1 GB of downloads)
   ```
   git clone https://github.com/starling-client/porter
   cd porter
   cp porter.env.example porter.env
   nano porter.env
   sudo bash install.sh
   ```
4. **HTTPS:** send the subdomain to `127.0.0.1:4821`, keeping the original `Host` header. With Caddy, that is all of it:
   ```
   port.yourdomain.com {
       reverse_proxy 127.0.0.1:4821
   }
   ```
   With nginx, use `proxy_set_header Host $host;`, `proxy_set_header X-Forwarded-For $remote_addr;`, `client_max_body_size 3m;` and `proxy_read_timeout 120s;`.
5. **Check:** open `https://port.yourdomain.com/review` and sign in with Discord.

Set `PORTER_REVISORES` in `porter.env` to the root reviewers' Discord user IDs and display names, comma-separated as `ID:name`. Reviewers can open **Manage reviewers** from `/review` to add another reviewer by Discord user ID and display name, remove reviewers in their branch, or allow/disable invite permission for reviewers they added directly. Added reviewers can then sign in at `/review` with Discord. Reviewer membership and invite permissions are stored in `/var/lib/porter/dados/reviewers.json`.

If you use Cloudflare, turn off bot challenges for this subdomain, or Claude cannot connect.

## Good to know

- **It compiles code from strangers.** Each build runs in a sandbox: no network, no access to other projects or to the server's files, with memory and time limits. A sandbox is not perfect, so a separate VM is safer than a server that holds other important things.
- **It updates itself.** Every 5 minutes it looks at the `main` branch here. A new version is downloaded and tried first; if it fails, the old one stays or comes back. So whoever can push to this repository can run code on the server as the limited `porter` user, never as root. To turn it off: `sudo systemctl disable --now porter-update.timer`.
- **What it changes:** `/opt/porter`, `/var/lib/porter`, `/var/lib/porter-update`, `/etc/porter.env`, `/usr/local/sbin/porter-update`, two systemd services and a timer, a `porter` user, some apt packages and, on Ubuntu, one AppArmor profile that allows only this sandbox to run.
- **Logs:** `journalctl -u porter -f`, and `journalctl -u porter-update` for updates
- **Restart:** `sudo systemctl restart porter`
- **System update:** only when the Rust version, the SDK or the installer changes: `git pull && sudo bash install.sh`. It keeps the data.
- **Backup:** `/var/lib/porter/dados` has the accounts, projects and submitted ports.
- **Remove:** `sudo systemctl disable --now porter porter-update.timer`, then delete the paths above.

## What is here

| | |
|---|---|
| `conector/` | the web service (Node). Comments are in Portuguese |
| `install.sh`, `update.sh` | server setup and automatic updates |
| `hopper.tar.gz` | Hopper, MIT, its licence is inside |

Secrets and people's data are never in this repository.
