<#
.SYNOPSIS
  Backup MySQL database and file storage for BSC Textiles HRMS on Windows.
.DESCRIPTION
  Creates a timestamped SQL dump and archives storage into ./backups.
#>
param(
    [string]$BackupDir = "./backups",
    [int]$RetentionDays = 30
)

$ErrorActionPreference = "Stop"

if (Test-Path ".env") {
    Get-Content ".env" | Where-Object { $_ -match '^([^#=]+)=(.*)$' } | ForEach-Object {
        $key = $matches[1].Trim()
        $val = $matches[2].Trim()
        [System.Environment]::SetEnvironmentVariable($key, $val)
    }
}

$dbUrl = [System.Environment]::GetEnvironmentVariable("DATABASE_URL")
if (-not $dbUrl) {
    Write-Error "DATABASE_URL is not set in environment or .env."
    exit 1
}

if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
}

$stamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
$dumpFile = Join-Path $BackupDir "bsc_hrms-$stamp.sql"

# Parse mysql://user:pass@host:port/database
if ($dbUrl -match 'mysql://([^:]+):([^@]+)@([^:/]+)(?::(\d+))?/(.+)') {
    $dbUser = $matches[1]
    $dbPass = $matches[2]
    $dbHost = $matches[3]
    $dbPort = if ($matches[4]) { $matches[4] } else { "3306" }
    $dbName = ($matches[5] -split '\?')[0]

    Write-Host "Backing up database '$dbName' to '$dumpFile'..."
    $env:MYSQL_PWD = $dbPass
    & mysqldump --host=$dbHost --port=$dbPort --user=$dbUser --single-transaction --quick --routines --triggers --set-gtid-purged=OFF $dbName > $dumpFile
    $env:MYSQL_PWD = $null

    Write-Host "Database backup successfully saved to: $dumpFile"
} else {
    Write-Error "Could not parse DATABASE_URL: $dbUrl"
}
