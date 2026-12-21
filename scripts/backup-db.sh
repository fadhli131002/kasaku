#!/usr/bin/env bash
# PRD 9.5 & FR-EXP-02: Cadangan harian basis data PostgreSQL terenkripsi (retensi 14 hari)
# Pasang di cron VPS (misal setiap jam 02:00 WIB):
# 0 2 * * * BACKUP_PASSPHRASE="ganti_passphrase_kuat" /opt/aplikasi-keuangan/scripts/backup-db.sh

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/keuangan-keluarga}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
CONTAINER_NAME="${CONTAINER_NAME:-keuangan-keluarga-db}"
DB_USER="${DB_USER:-keuangan}"
DB_NAME="${DB_NAME:-keuangan_keluarga}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="${BACKUP_DIR}/${DB_NAME}-${TIMESTAMP}.sql.gz.enc"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "ERROR: Environment variable BACKUP_PASSPHRASE wajib diisi." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

docker exec "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" "${DB_NAME}" \
  | gzip -9 \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -pass env:BACKUP_PASSPHRASE -out "${OUT_FILE}"

chmod 600 "${OUT_FILE}"

# Hapus cadangan lebih lama dari 14 hari
find "${BACKUP_DIR}" -type f -name "${DB_NAME}-*.sql.gz.enc" -mtime +"${RETENTION_DAYS}" -delete

echo "Cadangan terenkripsi selesai: ${OUT_FILE}"
# Untuk memulihkan:
# openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in FILE.sql.gz.enc | gunzip | docker exec -i keuangan-keluarga-db psql -U keuangan keuangan_keluarga
