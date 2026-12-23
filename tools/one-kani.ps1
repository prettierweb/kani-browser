# One Kani: the "Kani Browser" shortcuts (start-up and Desktop) ran Kani from source, which the taskbar calls Electron
# and which the real app then hands every click to. This points them at the built Kani.exe.
#   powershell -ExecutionPolicy Bypass -File tools\one-kani.ps1         point them at Kani.exe (keeps the old ones)
#   powershell -ExecutionPolicy Bypass -File tools\one-kani.ps1 -Undo   put the old ones back
param([switch]$Undo)
$ErrorActionPreference = 'Stop'
$exe = Join-Path (Split-Path $PSScriptRoot) 'dist\Kani-win32-x64\Kani.exe'
$keep = Join-Path $env:APPDATA 'Kani\shortcuts-before-one-kani'
$links = @{
  'startup.lnk' = Join-Path ([Environment]::GetFolderPath('Startup')) 'Kani Browser.lnk'
  'desktop.lnk' = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Kani Browser.lnk'
}
if (-not $Undo -and -not (Test-Path $exe)) { throw "No $exe. Run: npm run app" }
New-Item -ItemType Directory -Force $keep | Out-Null
$sh = New-Object -ComObject WScript.Shell
foreach ($k in $links.Keys) {
  $at = $links[$k]
  $old = Join-Path $keep $k
  if ($Undo) {
    if (Test-Path $old) { Copy-Item $old $at -Force; "put back $at" }
    continue
  }
  if (-not (Test-Path $at)) { continue }
  if (-not (Test-Path $old)) { Copy-Item $at $old }
  $s = $sh.CreateShortcut($at)
  $s.TargetPath = $exe
  $s.Arguments = ''
  $s.WorkingDirectory = Split-Path $exe
  $s.IconLocation = "$exe,0"
  $s.Save()
  "$at -> $exe"
}
