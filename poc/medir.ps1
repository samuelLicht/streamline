# Pruebas 2, 3 y 4 en tu equipo.
# Uso (desde la carpeta del repositorio, en PowerShell):
#   ./poc/medir.ps1                 # 10 millones de filas, 4 GB para DuckDB
#   ./poc/medir.ps1 -Filas 20000000 -MemoriaMB 8192
param(
  [int]$Filas = 10000000,
  [int]$MemoriaMB = 4096
)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force poc/salida | Out-Null
Write-Host "Compilando las pruebas (la primera vez tarda varios minutos)..."
cargo build -p streamline-poc --release --locked
$csv = "poc/salida/ventas_$Filas.csv"
if (-not (Test-Path $csv)) {
  ./target/release/streamline-poc.exe generar $Filas $csv
}
$salida = "poc/salida/resultados-pc-$MemoriaMB.md"
./target/release/streamline-poc.exe medir $csv $MemoriaMB $salida
Write-Host ""
Write-Host "Listo. Copia el contenido de $salida y pégalo en el chat."
