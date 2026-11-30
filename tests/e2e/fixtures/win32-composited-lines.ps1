param([string]$Lines, [int]$Count)
$ErrorActionPreference = 'Stop'
Add-Type -Name DesktopPixels -Namespace JanusTest -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr mode);
[DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr window);
[DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr window, IntPtr dc);
[DllImport("gdi32.dll")] public static extern uint GetPixel(IntPtr dc, int x, int y);
'@
$null = [JanusTest.DesktopPixels]::SetThreadDpiAwarenessContext([IntPtr](-4))
$dc = [JanusTest.DesktopPixels]::GetDC([IntPtr]::Zero)
try {
  foreach ($line in $Lines.Split(';')) {
    $x, $y = [int[]]$line.Split(',')
    $samples = for ($i = 0; $i -lt $Count; $i++) {
      [JanusTest.DesktopPixels]::GetPixel($dc, $x + $i, $y) -band 255
    }
    $samples -join ','
  }
} finally {
  $null = [JanusTest.DesktopPixels]::ReleaseDC([IntPtr]::Zero, $dc)
}
