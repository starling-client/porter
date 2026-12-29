#!/bin/bash
# Brings /opt/porter/conector to the newest version on GitHub. systemd runs it every 5 minutes as root.
# It only replaces the web service's own code. This script, the sandbox and the system never change by themselves.
#   porter-update --first   used by install.sh: only downloads, does not touch the service
set -euo pipefail
R=${PORTER_REPO:-starling-client/porter}; BR=${PORTER_BRANCH:-main}; O=/opt/porter; V=/var/lib/porter; VS=$O/versions; ST=/var/lib/porter-update
export HOME=/root PATH=$O/node/bin:/usr/sbin:/usr/bin:/sbin:/bin
mkdir -p $VS $ST; exec 9>$ST/lock; flock -n 9 || exit 0
say() { echo "porter-update: $*"; }
NEW=$(timeout 60 git ls-remote "https://github.com/$R" "refs/heads/$BR" | cut -f1)
[[ $NEW =~ ^[0-9a-f]{40}$ ]] || { say "GitHub did not answer"; exit 0; }
OLD=$(basename "$(readlink $O/conector || true)")
[ "$NEW" != "$OLD" ] || exit 0
[ "$NEW" != "$(cat $ST/bad 2>/dev/null || true)" ] || exit 0
FIRST=${1:-}
# Nobody loses a build because of an update, unless builds never stop for an hour.
if [ -z "$FIRST" ] && pgrep -u porter -x cargo >/dev/null; then
  [ -e $ST/waiting ] || touch $ST/waiting
  [ -n "$(find $ST/waiting -mmin +60)" ] || exit 0
fi
rm -f $ST/waiting

# Everything that comes from outside is unpacked and tried as the porter user, never as root.
T=$(mktemp -d $V/tmp/update-XXXX); chown porter:porter "$T"; trap 'rm -rf "${T:?}"' EXIT
as() { runuser -u porter -- env -i HOME="$T" TMPDIR="$T" PATH="$PATH" "$@"; }
bad() { say "version ${NEW:0:8} refused: $*"; echo "$NEW" > $ST/bad; exit 1; }
later() { say "$*, trying again later"; exit 0; }
as curl -fsSL --retry 3 --max-time 300 -o "$T/v.tar.gz" "https://codeload.github.com/$R/tar.gz/$NEW" || later "download failed"
as mkdir "$T/v"; as tar xzf "$T/v.tar.gz" -C "$T/v" --strip-components=1 --no-same-owner || bad "damaged archive"
[ -f "$T/v/conector/servidor.mjs" ] || bad "servidor.mjs is missing"
(cd "$T/v/conector" && as timeout 300 npm ci --silent --omit=dev --ignore-scripts) || later "npm did not finish"
[ -z "$(find "$T/v/conector" -type l -not -path '*/node_modules/.bin/*')" ] || bad "links are not allowed"
rm -rf "$T/v/conector/node_modules/.bin"
P=$(shuf -i 20000-29999 -n1); as mkdir "$T/data"
as PORTER_DADOS="$T/data" PORTER_SDK=$V/sdk PORTER_PORTA=$P PORTER_URL=https://check.invalid PORTER_SURFACE=$O/surface.json timeout 40 node "$T/v/conector/servidor.mjs" >"$T/log" 2>&1 & 
up() { local c; for _ in $(seq "$3"); do c=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -H "Host: $1" "http://127.0.0.1:$2/review" || true); [ "$c" = 200 ] && return 0; sleep 1; done; return 1; }
up check.invalid "$P" 20 || { tail -5 "$T/log" | cut -c1-300; bad "it does not start"; }
pkill -u porter -f "^node $T/v/conector/servidor.mjs" || true

rm -rf "${VS:?}/$NEW"; cp -r --no-preserve=mode,ownership "$T/v/conector" "$VS/$NEW"; chmod -R go-w,a+rX "$VS/$NEW"
swap() { ln -sfn "$1" $O/conector.new; mv -T $O/conector.new $O/conector; }
swap "$VS/$NEW"
if [ -z "$FIRST" ]; then
  systemctl restart porter
  . <(grep -E '^PORTER_(URL|PORTA)=[A-Za-z0-9:/._-]+$' /etc/porter.env); H=${PORTER_URL#https://}
  if ! up "$H" "${PORTER_PORTA:-4821}" 25; then swap "$VS/$OLD"; systemctl restart porter; bad "it did not answer, went back to ${OLD:0:8}"; fi
fi
say "now on ${NEW:0:8}"
# Keep the last three.
ls -1t $VS | tail -n +4 | while read -r d; do [[ $d =~ ^[0-9a-f]{40}$ ]] && [ "$d" != "$NEW" ] && [ "$d" != "$OLD" ] && rm -rf "${VS:?}/$d"; done || true
