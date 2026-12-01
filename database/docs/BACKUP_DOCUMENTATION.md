# Database Backup & Recovery Documentation

## 1. Overview
The BSC Textiles HRMS application uses **MySQL 8.0+** as its primary relational database. This document defines the backup, recovery, and maintenance procedures to ensure high availability and zero data loss.

## 2. Backup Strategy

### 2.1 Automated Nightly Backups
Nightly backups should be run during off-peak hours (e.g., 02:00 AM) using `database/scripts/backup.sh` (or `backup.ps1` on Windows).
The backup executes:
1. `mysqldump` with `--single-transaction --quick --routines --triggers` to produce a consistent point-in-time snapshot without locking database tables.
2. An archive of the file storage directory (containing uploaded employee documents and ID photos).
3. Compression and timestamping of dump files: `bsc_hrms-YYYYMMDD-HHMMSS.sql.gz`.
4. Automated pruning of backup files older than the retention period (default: 30 days).

### 2.2 Pre-Migration Backups
Before running any database migration (`npm run db:migrate` or applying SQL scripts), run a manual backup:
```bash
# On Linux / macOS / Bash:
bash database/scripts/backup.sh

# On Windows (PowerShell):
powershell -ExecutionPolicy Bypass -File database/scripts/backup.ps1
```

## 3. Restoration Procedure

### 3.1 Restoring a Database Dump
To restore a specific SQL dump:
```bash
# Using the restore script:
bash database/scripts/restore.sh ./backups/bsc_hrms-20261130-120000.sql

# Or directly with MySQL CLI:
mysql -u bsc_app -p -h 127.0.0.1 bsc_hrms < ./backups/bsc_hrms-20261130-120000.sql
```

### 3.2 Restoring File Storage
If storage archives are included:
```bash
tar -xzf ./backups/bsc_storage-20261130-120000.tar.gz -C ./storage
```

## 4. Database Integrity Verification
After restoration:
1. Run `npm run db:migrate` or verify the connection with the `mysql` client.
2. Verify foreign key constraints and row counts:
   ```sql
   SELECT table_name, table_rows FROM information_schema.tables WHERE table_schema = 'bsc_hrms';
   ```
3. Test read/write operations by running the automated integration test suite:
   ```bash
   npm test
   ```
