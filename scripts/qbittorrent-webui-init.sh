#!/usr/bin/with-contenv bash
set -euo pipefail

CONFIG_DIR="/config/qBittorrent"
CONF_FILE="${CONFIG_DIR}/qBittorrent.conf"
USERNAME="${QBITTORRENT_USERNAME:-admin}"
PASSWORD="${QBITTORRENT_PASSWORD:-adminadmin}"
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
MOVIES_PATH="${MOVIES_PATH:-/var/movies}"

mkdir -p "${CONFIG_DIR}"
chmod 755 "${CONFIG_DIR}"

if ! command -v python3 >/dev/null 2>&1; then
  echo "[custom-init] installing python3 for config provisioning..."
  if command -v apk >/dev/null 2>&1; then
    apk add --no-cache python3
  elif command -v apt-get >/dev/null 2>&1; then
    apt-get update
    apt-get install -y --no-install-recommends python3
    rm -rf /var/lib/apt/lists/*
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y python3
    dnf clean all
  else
    echo "[custom-init] unable to install python3 automatically" >&2
    exit 1
  fi
fi

echo "[custom-init] ensuring WebUI credentials are provisioned"
CONFIG_PATH="${CONF_FILE}" PYTHONUNBUFFERED=1 \
USERNAME="${USERNAME}" PASSWORD="${PASSWORD}" MOVIES_PATH="${MOVIES_PATH}" \
python3 <<'PY'
import base64
import configparser
import hashlib
import os
import pathlib
import secrets

conf_path = pathlib.Path(os.environ["CONFIG_PATH"])
username = os.environ.get("USERNAME", "admin")
password = os.environ.get("PASSWORD", "adminadmin")
movies_path = os.environ.get("MOVIES_PATH", "/var/movies")

config = configparser.RawConfigParser()
config.optionxform = str
if conf_path.exists():
    config.read(conf_path)

for section in ("Preferences", "LegalNotice"):
    if not config.has_section(section):
        config.add_section(section)

salt = secrets.token_bytes(16)
derived = hashlib.pbkdf2_hmac(
    "sha512", password.encode("utf-8"), salt, 100000
)
value = "@ByteArray({}:{})".format(
    base64.b64encode(salt).decode("ascii"),
    base64.b64encode(derived).decode("ascii"),
)
config.set("Preferences", "WebUI\\Username", username)
config.set("Preferences", "WebUI\\Password_PBKDF2", value)
config.set("Preferences", "Downloads\\SavePath", movies_path)
# Enable a global ratio limit that pauses torrents once they finish
# seeding, without removing them. ratio=0 with action=0 means "pause
# immediately after completion".
config.set("Preferences", "Bittorrent\\MaxRatioEnabled", "true")
config.set("Preferences", "Bittorrent\\MaxRatio", "0")
config.set("Preferences", "Bittorrent\\MaxRatioAction", "0")
config.set("Preferences", "Bittorrent\\MaxSeedingMinutesEnabled", "false")
config.set("Preferences", "Bittorrent\\MaxSeedingMinutes", "-1")
config.set("LegalNotice", "Accepted", "true")

with conf_path.open("w") as fp:
    config.write(fp, space_around_delimiters=False)
PY

chown "${PUID}:${PGID}" "${CONF_FILE}"
chmod 600 "${CONF_FILE}"

# Ensure the movies download directory exists and is writable by the qBittorrent user.
mkdir -p "${MOVIES_PATH}"
chown -R "${PUID}:${PGID}" "${MOVIES_PATH}"
chmod 775 "${MOVIES_PATH}"
