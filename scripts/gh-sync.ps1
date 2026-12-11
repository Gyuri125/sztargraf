<#
 Upload files to GitHub through the REST API (via gh). Use this on networks where
 `git push` fails (e.g. TLS-inspecting corporate proxies).
 Usage: .\scripts\gh-sync.ps1 [-Repo Gyuri125/sztargraf] [-Branch main] [-Message "msg"]
 Uploads every non-ignored file whose content differs from the remote.
#>
param(
  [string]$Repo = "Gyuri125/sztargraf",
  [string]$Branch = "main",
  [string]$Message = "Sync from local"
)
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = "C:\Program Files\GitHub CLI\gh.exe" }
$root = (git rev-parse --show-toplevel).Trim()
Set-Location $root
$files = git ls-files --cached --others --exclude-standard
foreach ($rel in $files) {
  $rel = $rel.Trim('"')
  if (-not (Test-Path -LiteralPath $rel -PathType Leaf)) { continue }
  $bytes = [IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $rel))
  $sha = $null
  $remote = & $gh api "repos/$Repo/contents/$rel`?ref=$Branch" 2>$null | ConvertFrom-Json
  if ($remote.sha) {
    $blob = [Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)") + [byte]0 + $bytes
    $local = ([BitConverter]::ToString([Security.Cryptography.SHA1]::Create().ComputeHash($blob)) -replace '-', '').ToLower()
    if ($local -eq $remote.sha) { continue }
    $sha = $remote.sha
  }
  $body = @{ message = "$Message ($rel)"; content = [Convert]::ToBase64String($bytes); branch = $Branch }
  if ($sha) { $body.sha = $sha }
  $body | ConvertTo-Json | & $gh api -X PUT "repos/$Repo/contents/$rel" --input - --jq '.commit.sha' | ForEach-Object { "$rel -> $_" }
}
