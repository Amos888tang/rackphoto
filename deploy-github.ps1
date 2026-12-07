$ErrorActionPreference = "Stop"
$RepoDir = $PSScriptRoot

Write-Host "1/3 建置正式版前端 (base: /rackphoto/)..." -ForegroundColor Cyan
Set-Location $RepoDir
npm run build
if ($LASTEXITCODE -ne 0) { throw "Vite 建置失敗" }

Write-Host "2/3 推送原始碼至 main 分支..." -ForegroundColor Cyan
git push -u origin main

Write-Host "3/3 發布靜態檔至 gh-pages 分支..." -ForegroundColor Cyan
$DistDir = Join-Path $RepoDir "dist"
$TempDir = Join-Path $env:TEMP ("rackphoto-ghpages-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null

try {
  Copy-Item -Path (Join-Path $DistDir "*") -Destination $TempDir -Recurse -Force
  # 停用 Jekyll 避免任何底線開頭資源被忽略
  New-Item -ItemType File -Force -Path (Join-Path $TempDir ".nojekyll") | Out-Null

  Set-Location $TempDir
  git init | Out-Null
  git checkout -b gh-pages | Out-Null
  git config user.name "Amos888tang"
  git config user.email "Amos888tang@users.noreply.github.com"
  git add -A
  git commit -m ("Deploy rackphoto to GitHub Pages (" + (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + ")") | Out-Null
  git remote add origin https://github.com/Amos888tang/rackphoto.git
  git push --force origin gh-pages
  if ($LASTEXITCODE -ne 0) { throw "推送 gh-pages 分支失敗" }
} finally {
  Set-Location $RepoDir
  Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "部署完成！手機開啟網址：https://amos888tang.github.io/rackphoto/" -ForegroundColor Green
