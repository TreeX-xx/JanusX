// Paths and data are sent as JSON on stdin. Reject links on every ancestor, including the root.
const guard = String.raw`
function Check([string]$x) {
  while ($x.Length -gt 3) {
    $a=[IO.File]::GetAttributes($x)
    if ($a -band 0x406) { throw 'path' }
    $x=[IO.Path]::GetDirectoryName($x)
  }
}
function Hash([string]$x) {
  $s=[IO.File]::OpenRead($x)
  try {
    if ($s.Length -gt 67108864) { throw 'size' }
    $h=[Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($h.ComputeHash($s)).Replace('-','').ToLowerInvariant() }
    finally { $h.Dispose() }
  } finally { $s.Dispose() }
}
`

// Resolve the SSH account's actual desktop, which may be redirected. The client validates it before listing anything.
export const desktopScript = String.raw`# janusx.desktop
[Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
`

export const directoryScript = String.raw`# janusx.directory
${guard}
try {
  $x=[string]$p.path
  Check $x
  $dir=[IO.DirectoryInfo]::new($x)
  $rows=[Collections.Generic.List[object]]::new()
  $skip=0
  foreach ($item in $dir.EnumerateFileSystemInfos()) {
    if ($item.Attributes -band 0x406) { $skip++; continue }
    if ($item.Name.IndexOf([string]$p.filter,[StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
    if ($rows.Count -ge 10000) { 'TOO_MANY'; exit 0 }
    $rows.Add($item)
  }
  $entries=@($rows | Sort-Object @{Expression={$_ -is [IO.FileInfo]}},Name |
    Select-Object -Skip $p.offset -First $p.limit | ForEach-Object {
      $d=$_ -is [IO.DirectoryInfo]
      @{name=$_.Name;folder=$d;size=if($d){0}else{$_.Length};modified=[long](($_.LastWriteTimeUtc.Ticks-621355968000000000)/10000)}
    })
  @{entries=$entries;total=$rows.Count;skipped=$skip} | ConvertTo-Json -Depth 4 -Compress
} catch { 'DIRECTORY_FAILED' }
`

// Bounded breadth-first name search. Do not follow junctions or open file contents.
export const searchScript = String.raw`# janusx.search
${guard}
try {
  $x=[string]$p.path
  Check $x
  $q=[Collections.Generic.Queue[string]]::new()
  $q.Enqueue($x)
  $hits=[Collections.Generic.List[object]]::new()
  $n=0; $seen=0; $skip=0; $limit=$false
  :walk while ($q.Count) {
    if (++$n -gt 128) { $limit=$true; break }
    $cur=$q.Dequeue()
    try {
      Check $cur
      foreach ($i in ([IO.DirectoryInfo]::new($cur)).EnumerateFileSystemInfos()) {
        if (++$seen -gt 5000) { $limit=$true; break walk }
        if (($i.Attributes -band 0x406) -or $i.FullName.Length -gt 255 -or $i.Name -match '^\.|^(AppData|Start Menu|Startup)$|credentials?|secrets?|passwords?|tokens?|id_rsa|authorized_keys|\.janusx-') { $skip++; continue }
        if ($i -is [IO.DirectoryInfo]) { $q.Enqueue($i.FullName); continue }
        if ($i.Name.IndexOf([string]$p.filter,[StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
        if ($hits.Count -ge $p.limit) { $limit=$true; break walk }
        $hits.Add(@{name=$i.FullName.Substring($x.Length+1).Replace('\','/');folder=$false;size=$i.Length;
          modified=[long](($i.LastWriteTimeUtc.Ticks-621355968000000000)/10000)})
      }
    } catch { if ($cur -eq $x) { throw }; $skip++ }
  }
  @{entries=$hits.ToArray();total=$hits.Count;skipped=$skip;limited=$limit} | ConvertTo-Json -Depth 4 -Compress
} catch { 'DIRECTORY_FAILED' }
`

export const statScript = String.raw`# janusx.stat
${guard}
try {
  $x=[string]$p.path
  Check ([IO.Path]::GetDirectoryName($x))
  if ($p.absent) {
    if ([IO.File]::Exists($x) -or [IO.Directory]::Exists($x)) { 'EXISTS' } else { 'ABSENT' }
    exit 0
  }
  Check $x
  $f=[IO.FileInfo]::new($x)
  if (!$f.Exists) { 'FILE_FAILED'; exit 0 }
  if ($f.Length -gt $p.limit) { 'TRANSFER_SIZE'; exit 0 }
  @{size=$f.Length;version=(Hash $x)} | ConvertTo-Json -Compress
} catch { 'FILE_FAILED' }
`

// Never overwrite a destination. Only edit uses File.Replace, with an adjacent uniquely named backup.
export const changeScript = String.raw`# janusx.change
${guard}
try {
  $x=[string]$p.path
  $y=[string]$p.destination
  $a=$p.action
  Check ([IO.Path]::GetDirectoryName($y))
  if ($x) {
    Check $x
    if ((Hash $x) -cne $p.version) { 'CONFLICT'; exit 0 }
  }
  if ([IO.File]::Exists($y) -or [IO.Directory]::Exists($y)) { 'EXISTS'; exit 0 }
  switch ($a) {
    'newFolder' {
      [void][IO.Directory]::CreateDirectory($y)
      Check $y
      if (![IO.Directory]::Exists($y)) { throw 'folder' }
    }
    'newFile' {
      $b=[Convert]::FromBase64String($p.value)
      $s=[IO.File]::Open($y,'CreateNew','Write','None')
      try { $s.Write($b,0,$b.Length); $s.Flush($true) } finally { $s.Dispose() }
    }
    'copyFile' { [IO.File]::Copy($x,$y,$false) }
    'moveFile' { [IO.File]::Move($x,$y) }
    default { throw 'operation' }
  }
  if ($a -ne 'newFolder' -and (Hash $y) -cne $p.version) { 'STATE_MISMATCH'; exit 0 }
  if ($a -eq 'moveFile' -and [IO.File]::Exists($x)) { 'STATE_MISMATCH'; exit 0 }
  'VERIFIED'
} catch { 'FILE_FAILED' }
`
