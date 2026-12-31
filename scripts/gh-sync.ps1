<#
 Push all modified local files to GitHub in ONE atomic commit via the GitHub Git Data API (gh).
 Works on corporate networks where `git push` fails due to TLS inspection, and avoids triggering
 intermediate broken GitHub Actions builds from per-file commits.

 Usage: .\scripts\gh-sync.ps1 [-Repo Gyuri125/sztargraf] [-Branch main] [-Message "msg"]
#>
param(
  [string]$Repo = "Gyuri125/sztargraf",
  [string]$Branch = "main",
  [string]$Message = "Sync from local"
)
$ErrorActionPreference = "Stop"

$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = "C:\Program Files\GitHub CLI\gh.exe" }
$root = (git rev-parse --show-toplevel).Trim()
Set-Location $root

# 1. Fetch current HEAD commit & full remote tree in 2 API calls
$ref = & $gh api "repos/$Repo/git/ref/heads/$Branch" | ConvertFrom-Json
$headSha = $ref.object.sha
$commit = & $gh api "repos/$Repo/git/commits/$headSha" | ConvertFrom-Json
$baseTreeSha = $commit.tree.sha
$treeResp = & $gh api "repos/$Repo/git/trees/${baseTreeSha}?recursive=1" | ConvertFrom-Json

$remoteSha = @{}
foreach ($item in $treeResp.tree) {
  if ($item.type -eq "blob") { $remoteSha[$item.path] = $item.sha }
}

# 2. Find changed or added local files (respecting .gitignore)
$files = git ls-files --cached --others --exclude-standard
$treeEntries = New-Object System.Collections.ArrayList

foreach ($rel in $files) {
  $rel = $rel.Trim('"')
  if (-not (Test-Path -LiteralPath $rel -PathType Leaf)) { continue }
  $bytes = [IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $rel))
  $hdr = [Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)")
  $blobBytes = New-Object byte[] ($hdr.Length + 1 + $bytes.Length)
  [Buffer]::BlockCopy($hdr, 0, $blobBytes, 0, $hdr.Length)
  $blobBytes[$hdr.Length] = 0
  [Buffer]::BlockCopy($bytes, 0, $blobBytes, $hdr.Length + 1, $bytes.Length)
  $localSha = ([BitConverter]::ToString([Security.Cryptography.SHA1]::Create().ComputeHash($blobBytes)) -replace '-', '').ToLower()

  if ($remoteSha.ContainsKey($rel) -and $remoteSha[$rel] -eq $localSha) { continue }

  $blobPayload = @{ content = [Convert]::ToBase64String($bytes); encoding = "base64" } | ConvertTo-Json -Compress
  $created = $blobPayload | & $gh api -X POST "repos/$Repo/git/blobs" --input - | ConvertFrom-Json
  [void]$treeEntries.Add(@{ path = $rel; mode = "100644"; type = "blob"; sha = $created.sha })
  Write-Host "staged: $rel"
}

if ($treeEntries.Count -eq 0) {
  Write-Host "Everything up to date."
  exit 0
}

# 3. Create one tree, one commit, and fast-forward the branch ref
$newTree = (@{ base_tree = $baseTreeSha; tree = @($treeEntries) } | ConvertTo-Json -Depth 5 -Compress) |
  & $gh api -X POST "repos/$Repo/git/trees" --input - | ConvertFrom-Json

$newCommit = (@{ message = $Message; tree = $newTree.sha; parents = @($headSha) } | ConvertTo-Json -Compress) |
  & $gh api -X POST "repos/$Repo/git/commits" --input - | ConvertFrom-Json

(@{ sha = $newCommit.sha } | ConvertTo-Json -Compress) |
  & $gh api -X PATCH "repos/$Repo/git/refs/heads/$Branch" --input - | Out-Null

Write-Host "Pushed $($treeEntries.Count) files in 1 atomic commit: $($newCommit.sha)"
