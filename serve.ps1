# Local server to play and install Illa Zero as a PWA.
# Usage: powershell -ExecutionPolicy Bypass -File serve.ps1   then open http://localhost:8138
param([int]$Port = 8138)
$root = $PSScriptRoot
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript'; '.webmanifest'='application/manifest+json'; '.png'='image/png'; '.jpg'='image/jpeg'; '.json'='application/json'; '.css'='text/css'; '.gltf'='model/gltf+json'; '.glb'='model/gltf-binary'; '.bin'='application/octet-stream' }
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
Write-Host "Illa Zero at http://localhost:$Port  (Ctrl+C to stop)"
while ($l.IsListening) {
  $ctx = $l.GetContext()
  $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
  if ($path -eq '') { $path = 'index.html' }
  $file = [IO.Path]::GetFullPath((Join-Path $root $path))
  if ($file.StartsWith($root) -and (Test-Path -LiteralPath $file -PathType Leaf)) {
    $bytes = [IO.File]::ReadAllBytes($file)
    $ext = [IO.Path]::GetExtension($file).ToLower()
    $ctx.Response.ContentType = $(if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' })
    $ctx.Response.Headers.Add('Cache-Control', 'no-cache')
    try { $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length) } catch {}
  } else { $ctx.Response.StatusCode = 404 }
  try { $ctx.Response.Close() } catch {}
}
