# Uploads the Job Finder app to your GitHub account and turns on free hosting.
# Run again any time to upload changes. Personal files (my-info.json) are never uploaded.
param([string]$Repo = "job-finder")
$ErrorActionPreference = "Continue"  # gh prints harmless "not found" notes; exit codes are checked instead
$root = Split-Path $PSScriptRoot -Parent
$user = gh api user --jq .login
if (-not $user) { throw "Not logged in. Run: gh auth login -s workflow" }
Write-Host "GitHub account: $user"

gh repo view "$user/$Repo" *> $null
if ($LASTEXITCODE -ne 0) {
  gh repo create $Repo --public --description "My job finder app (no personal info stored here)"
  Start-Sleep 3
}

# Pack the PC helper so anyone can download it from the app.
$zip = Join-Path $root "docs\jobfinder-helper.zip"
$stage = Join-Path $env:TEMP "jobfinder-helper"
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$stage\extension" | Out-Null
Copy-Item "$root\extension\*" "$stage\extension\"
Compress-Archive -Path "$stage\extension" -DestinationPath $zip -Force
Remove-Item $stage -Recurse -Force

$files = Get-ChildItem $root -Recurse -File | Where-Object {
  $rel = $_.FullName.Substring($root.Length + 1)
  $rel -notmatch '(^|\\)(\.claude|__pycache__|\.git)(\\|$)' -and $rel -notmatch 'private|my-info|(^|\\)zz-|\.docx$|\.pdf$|APPLY-QUEUE'
}
$tmp = Join-Path $env:TEMP "jobfinder-upload.json"
foreach ($f in $files) {
  $path = $f.FullName.Substring($root.Length + 1) -replace '\\', '/'
  $sha = gh api "repos/$user/$Repo/contents/$path" --jq .sha 2>$null
  $body = @{ message = "Update $path"; content = [Convert]::ToBase64String([IO.File]::ReadAllBytes($f.FullName)) }
  if ($LASTEXITCODE -eq 0 -and $sha) { $body.sha = $sha }
  $body | ConvertTo-Json -Compress | Set-Content $tmp -Encoding ascii
  gh api -X PUT "repos/$user/$Repo/contents/$path" --input $tmp --silent
  Write-Host "  uploaded $path"
}
Remove-Item $tmp -ErrorAction SilentlyContinue

gh api "repos/$user/$Repo/pages" *> $null
if ($LASTEXITCODE -ne 0) {
  gh api -X POST "repos/$user/$Repo/pages" -f "source[branch]=main" -f "source[path]=/docs" --silent
  Write-Host "Free hosting turned on."
}
Write-Host ""
Write-Host "Your app:   https://$user.github.io/$Repo/"
Write-Host "Daily robot: https://github.com/$user/$Repo/actions"
