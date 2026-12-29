#!/bin/bash
# Installs or updates the Starling porter. Run as root from this folder. Running it again is safe.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
die() { echo "STOP: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }
[ "$(id -u)" = 0 ] || die "run it with sudo"
[ "$(uname -m)" = x86_64 ] || die "needs an x86_64 server"
command -v apt-get >/dev/null || die "needs Ubuntu 24.04+ or Debian 13+"
[ -d /run/systemd/system ] || die "needs systemd (a real server or VM, not a container)"
[ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -ge 3500 ] || die "needs at least 4 GB of RAM"
[ -f porter.env ] || die "copy porter.env.example to porter.env and fill it in first"
sed -i 's/\r$//' porter.env
val() { grep -E "^$1=" porter.env | tail -1 | cut -d= -f2-; }
case "$(val PORTER_URL)" in https://*.*) ;; *) die "PORTER_URL must be the public https address";; esac
case "$(val PORTER_URL)" in *example.com*) die "PORTER_URL still has the example address";; esac
[ -n "$(val PORTER_DISCORD_ID)" ] && [ -n "$(val PORTER_DISCORD_SECRET)" ] || die "fill in the Discord ID and secret"
O=/opt/porter; V=/var/lib/porter
FREE=$(df -Pk /var/lib | awk 'NR==2{print int($4/1048576)}')
[ -d $V/sdk/.casa-sdk ] || [ "$FREE" -ge 15 ] || die "needs at least 15 GB free in /var/lib"

step "System packages"
export DEBIAN_FRONTEND=noninteractive
A="apt-get -o Acquire::Retries=10 -o Acquire::http::Timeout=20"
$A update -qq
$A install -y -qq openjdk-21-jre-headless gcc libc6-dev curl xz-utils ca-certificates python3 util-linux git procps >/dev/null
id porter >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin porter
mkdir -p $O/{node,tool,game,vineflower,hopper,dl,bin,versions}
get() { [ -e "$O/dl/$2" ] || { curl -fsSL --retry 8 --retry-all-errors --speed-limit 5000 --speed-time 30 -C - -o "$O/dl/$2.part" "$1"; mv "$O/dl/$2.part" "$O/dl/$2"; }; }
sum() { echo "$1  $O/dl/$2" | sha256sum -c --quiet || { rm -f "$O/dl/$2"; die "$2 is damaged, run this again"; }; }

step "Sandbox (bubblewrap 0.11 or newer, kept only for this service)"
if [ ! -x $O/bin/bwrap ]; then
  $A install -y -qq meson ninja-build pkg-config libcap-dev >/dev/null
  get https://github.com/containers/bubblewrap/releases/download/v0.13.1/bubblewrap-0.13.1.tar.xz bwrap.tar.xz
  sum 0e85c8702248b8dd64144f594147553650cdd0e4c951690345faace79c217c4d bwrap.tar.xz
  B=$(mktemp -d); tar xJf $O/dl/bwrap.tar.xz -C "$B" --strip-components=1
  (cd "$B" && meson setup out -Dman=disabled -Dselinux=disabled -Dtests=false >/dev/null && ninja -C out >/dev/null)
  install -m 755 "$B/out/bwrap" $O/bin/bwrap; rm -rf "${B:?}"
fi
# Ubuntu blocks unprivileged sandboxes. This allows it for this one program, not for the whole system.
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ]; then
  printf 'abi <abi/4.0>,\ninclude <tunables/global>\nprofile porter-bwrap /opt/porter/bin/bwrap flags=(unconfined) {\n  userns,\n}\n' > /etc/apparmor.d/porter-bwrap
  apparmor_parser -r /etc/apparmor.d/porter-bwrap
fi
runuser -u porter -- $O/bin/bwrap --unshare-all --unshare-user --disable-userns --cap-drop ALL --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 --proc /proc --dev /dev --tmpfs /tmp /usr/bin/true || die "the sandbox does not work here, so nothing was started. Send the line above."

step "Node, Rust and the Sunrise tools"
if [ ! -x $O/node/bin/node ]; then
  N=$(curl -fsS https://nodejs.org/dist/index.json | python3 -c 'import json,sys; print(next(x["version"] for x in json.load(sys.stdin) if x["version"].startswith("v26.")))')
  get https://nodejs.org/dist/$N/node-$N-linux-x64.tar.xz node.tar.xz
  sum "$(curl -fsS https://nodejs.org/dist/$N/SHASUMS256.txt | awk -v f=node-$N-linux-x64.tar.xz '$2==f{print $1}')" node.tar.xz
  tar xJf $O/dl/node.tar.xz -C $O/node --strip-components=1
fi
export RUSTUP_HOME=$O/rustup CARGO_HOME=$O/cargo
[ -x $CARGO_HOME/bin/rustup ] || curl -fsS --retry 8 https://sh.rustup.rs | sh -s -- -y -q --no-modify-path --profile minimal --default-toolchain none >/dev/null
$CARGO_HOME/bin/rustup -q toolchain install 1.99.1 --profile minimal -t wasm32-wasip1 >/dev/null
$CARGO_HOME/bin/rustup -q default 1.99.1 >/dev/null
S=https://github.com/sunrise-org/sunrise/releases/download; D=dev-2026-12-02-814d486
get $S/mod-tool/tool-x86_64-unknown-linux-gnu.tar.xz tool.tar.xz
curl -fsSL --retry 8 $S/mod-tool/SHA256SUMS -o $O/dl/tool.sums
sum "$(awk '$2 ~ /^\*?tool-x86_64-unknown-linux-gnu.tar.xz$/{print $1}' $O/dl/tool.sums)" tool.tar.xz
tar xJf $O/dl/tool.tar.xz -C $O/tool
get $S/$D/sunrise-linux-x86_64.tar.gz game.tar.gz
curl -fsSL --retry 8 $S/$D/SHA256SUMS -o $O/dl/game.sums
sum "$(awk '$2 ~ /^\*?sunrise-linux-x86_64.tar.gz$/{print $1}' $O/dl/game.sums)" game.tar.gz
tar xzf $O/dl/game.tar.gz -C $O/game

step "The porter"
get https://repo1.maven.org/maven2/org/vineflower/vineflower/1.12.0/vineflower-1.12.0.jar vineflower.jar
sum 1dfcfe974395734fa467ce620661c7623d05ba83670de0529b1fbd63ff548b9d vineflower.jar
cp $O/dl/vineflower.jar $O/vineflower/
tar xzf hopper.tar.gz -C $O/hopper --strip-components=1
chown -R root:root $O; chmod -R go-w,a+rX $O
install -d -o porter -g porter -m 700 $V $V/dados $V/sdk $V/tmp
systemctl stop porter-update.timer 2>/dev/null || true
install -m 755 update.sh /usr/local/sbin/porter-update
rm -f /var/lib/porter-update/bad
/usr/local/sbin/porter-update --first
[ -f $O/conector/servidor.mjs ] || die "could not download the porter, run this again"

if [ ! -d $V/sdk/.casa-sdk ]; then
  step "First build (downloads the SDK, takes a few minutes)"
  runuser -u porter -- env PATH=$O/node/bin:/usr/bin:/bin PORTER_DADOS=$V/dados PORTER_SDK=$V/sdk TMPDIR=$V/tmp $O/node/bin/node $O/conector/semeia.mjs || die "the first build failed"
fi
# The API index comes from the SDK that was just downloaded.
install -m 644 "$(find $V/sdk/.sdk -maxdepth 3 -path '*/sdk/surface.json' | head -1)" $O/surface.json

step "Service"
install -m 600 porter.env /etc/porter.env
install -m 644 porter.service /etc/systemd/system/porter.service
install -m 644 porter-update.service porter-update.timer /etc/systemd/system/
systemctl daemon-reload; systemctl enable -q porter; systemctl restart porter
P=$(val PORTER_PORTA); P=${P:-4821}; H=$(val PORTER_URL); H=${H#https://}; H=${H%%/*}
for i in $(seq 20); do C=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $H" http://127.0.0.1:$P/review || true); [ "$C" = 200 ] && break; sleep 1; done
[ "$C" = 200 ] || die "the service did not answer. See: journalctl -u porter -n 50"
systemctl enable -q --now porter-update.timer
echo; echo "READY on http://127.0.0.1:$P. Now point your HTTPS proxy at it (README, step 4)."
