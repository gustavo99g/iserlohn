# Backup diário: o banco (pg_dump) e a pasta de saves vão para o Google Drive pelo rclone.
FROM postgres:17
RUN apt-get update && apt-get install -y --no-install-recommends rclone ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY apps/backup/backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh
CMD ["backup.sh", "loop"]
