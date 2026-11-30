# PowerShell Database Restore Script for MySQL 8 (BSC Textiles HRMS)
param(
  [Parameter(Mandatory=$true)]
  [string]$BackupFile
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $BackupFile)) {
  Write-Error "Backup file '$BackupFile' does not exist."
  exit 1
}

$EnvFile = Join-Path $PSScriptRoot "..\..\.env"
if (Test-Path $EnvFile) {
  Get-Content $EnvFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
      $parts = $line.Split("=", 2)
      [System.Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim())
    }
  }
}

$DbUrl = [System.Environment]::GetEnvironmentVariable("DATABASE_URL")
if (-not $DbUrl) {
  Write-Error "DATABASE_URL not set in .env."
  exit 1
}

if ($DbUrl -match "mysql://([^:]+):([^@]+)@([^:/]+):?(\d+)?/(.+)") {
  $DbUser = $Matches[1]
  $DbPass = $Matches[2]
  $DbHost = $Matches[3]
  $DbPort = if ($Matches[4]) { $Matches[4] } else { "3306" }
  $DbName = ($Matches[5] -split "\?")[0]
} else {
  Write-Error "Could not parse DATABASE_URL."
  exit 1
}

Write-Host "Restoring database '$DbName' from '$BackupFile'..." -ForegroundColor Cyan

$MySqlExe = (Get-Command mysql.exe -ErrorAction SilentlyContinue)?.Source
if (-not $MySqlExe) {
  $PossiblePaths = @(
    "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe",
    "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe",
    "C:\tools\mysql\bin\mysql.exe"
  )
  foreach ($p in $PossiblePaths) {
    if (Test-Path $p) { $MySqlExe = $p; break }
  }
}

if (-not $MySqlExe) {
  Write-Error "mysql.exe CLI tool not found in PATH or standard Program Files."
  exit 1
}

$env:MYSQL_PWD = $DbPass
Get-Content $BackupFile | & $MySqlExe -h $DbHost -P $DbPort -u $DbUser $DbName
$env:MYSQL_PWD = $null

Write-Host "Database restore completed successfully!" -ForegroundColor Green
