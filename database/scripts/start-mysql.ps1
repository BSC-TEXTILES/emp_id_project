# ==============================================================================
# BSC Textiles HRMS - MySQL Service Launcher
# Starts the MySQL 8.0 server process with the project's dedicated data directory
# ==============================================================================

$MysqlBin = "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe"
$DataDir = "$PSScriptRoot\..\data"
$Port = 3308

if (-not (Test-Path $MysqlBin)) {
    Write-Error "mysqld.exe not found at $MysqlBin. Please verify your MySQL 8.0 installation."
    exit 1
}

$running = Get-Process mysqld -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "MySQL is already running as process $($running.Id) on port $Port." -ForegroundColor Green
    exit 0
}

Write-Host "Starting MySQL server daemon on 127.0.0.1:$Port..." -ForegroundColor Cyan
Start-Process -FilePath $MysqlBin -ArgumentList "--datadir=`"$DataDir`" --mysqlx=0 --port=$Port --bind-address=127.0.0.1" -WindowStyle Hidden

Start-Sleep -Seconds 3

$conn = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue
if ($conn) {
    Write-Host "MySQL server is successfully running and listening on port $Port." -ForegroundColor Green
} else {
    Write-Host "MySQL server started. Checking connectivity..." -ForegroundColor Yellow
}
