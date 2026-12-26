# The program on a clean Windows, as a person has it: the installer of the version before, the update it fetches and
# puts in by itself, a CAD build, a model from a picture on the processor, print files, the uninstaller. An installer
# that is already here as old.exe is taken instead: this code's own, before it is released.
#   windows-app.ps1 -From 0.3.5 -Model triposr
param([string]$From, [string]$Model = 'triposr')
$ErrorActionPreference = 'Stop'
$port = 7955; $key = 'windows-app-check'; $shots = New-Item -ItemType Directory -Force shots
$app = "$env:LOCALAPPDATA\Polyzon Maker\polyzon-maker.exe"
$headers = @{ Authorization = "Bearer $key" }
$failed = [System.Collections.Generic.List[string]]::new()
function Ask([string]$Method, [string]$Path, $Body, [int]$Timeout = 600) {
    $more = if ($Body -is [string]) { @{ Body = $Body; ContentType = 'application/json' } } elseif ($Body) { @{ InFile = $Body.FullName; ContentType = 'application/octet-stream' } } else { @{} }
    Invoke-RestMethod -Method $Method -Uri "http://127.0.0.1:$port$Path" -Headers $headers -TimeoutSec $Timeout @more
}
function Until([int]$Seconds, [scriptblock]$Ready) {
    $end = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $end) { try { $got = & $Ready; if ($got) { return $got } } catch {}; Start-Sleep 2 }
}
function Shot([string]$Name) {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $b = [System.Drawing.Bitmap]::new($s.Width, $s.Height)
    try { [System.Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size); $b.Save("$shots\$Name.png") } catch { "no screenshot: $_" }
}
# one step that fails is said and the rest still runs: a run here takes long
function Step([string]$Name, [scriptblock]$Work) {
    $t = Get-Date
    try { $said = & $Work; "ok    $Name ($([int]((Get-Date) - $t).TotalSeconds) s) $said" }
    catch { $failed.Add($Name); "FAIL  $Name ($([int]((Get-Date) - $t).TotalSeconds) s) $_" }
    Shot ($Name -replace '\W+', '-')
}
$latest = (Invoke-RestMethod https://maker.polyzon.org/latest.json).version
"from $From, the site offers $latest"

Step "install $From" {
    if (!(Test-Path old.exe)) { Invoke-WebRequest "https://maker.polyzon.org/$From/Polyzon-Maker_${From}_x64-setup.exe" -OutFile old.exe }
    $p = Start-Process .\old.exe /S -PassThru -Wait
    if ($p.ExitCode) { throw "exit $($p.ExitCode)" }
    ($script:version = (Get-Item $app).VersionInfo.ProductVersion)
}
# answered "no" to reports: this computer is no user
New-Item -ItemType Directory -Force "$env:APPDATA\org.polyzon.maker" | Out-Null
@{ onboarded = $true; language = 'en'; theme = 'light'; analytics = $false; consent = 3; api_enabled = $true; api_port = $port; api_token = $key; tray_told = $true } |
    ConvertTo-Json | Set-Content "$env:APPDATA\org.polyzon.maker\settings.json" -Encoding utf8NoBOM
Step 'start' {
    Start-Process $app
    $s = Until 90 { Ask Get /v1/status }
    if ($s.version -ne $script:version) { throw "answers as '$($s.version)'" }
    # larger than what the taskbar leaves of the screen, the window would hide its own settings
    Start-Sleep 4
    Add-Type -Namespace Win -Name Rect -MemberDefinition '[DllImport("user32.dll")] public static extern bool GetWindowRect(System.IntPtr h, int[] r);'
    Add-Type -AssemblyName System.Windows.Forms
    $r = [int[]]::new(4); [Win.Rect]::GetWindowRect((Get-Process polyzon-maker | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1).MainWindowHandle, $r) | Out-Null
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $said = "$($s.version), window $($r -join ' ') in $($area.Left) $($area.Top) $($area.Right) $($area.Bottom)"
    if ($r[3] -gt $area.Bottom -or $r[2] -gt $area.Right -or $r[0] -lt $area.Left -or $r[1] -lt $area.Top) { throw "the window is over the edge: $said" }
    $said
}
Step "update itself to $latest" {
    if ([version]$latest -le [version]$script:version) { return "nothing newer than $script:version" }
    Start-Sleep 60 # it looks 3 s after the start and fetches 14 MB
    # with the tray, closing puts the window away, and a waiting update goes in while it is away
    (Get-Process polyzon-maker | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1).CloseMainWindow() | Out-Null
    $s = Until 420 { $s = Ask Get /v1/status; if ($s.version -eq $latest) { $s } }
    if (!$s) { throw "still $((Get-Item $app).VersionInfo.ProductVersion) after 8 minutes" }
    "$($s.version), settings kept: $((Get-Content "$env:APPDATA\org.polyzon.maker\settings.json" | ConvertFrom-Json).api_token -eq $key)"
}
Step 'open the window again' {
    Start-Process $app; Start-Sleep 6
    $w = Get-Process polyzon-maker | Where-Object MainWindowHandle -ne 0
    if (!$w) { throw 'no window' }
    $w.MainWindowTitle
}
Step 'build a CAD example' {
    $a = Ask Post /v1/cad/open '{"example":"robot"}'
    if ($a.text -match 'building') { Start-Sleep 20; $a = Ask Post /v1/cad/status '{}' }
    if ($a.text -notmatch 'built') { throw $a.text.Substring(0, [Math]::Min(300, $a.text.Length)) }
    ($a.text -split "`n")[0]
}
Step "install $Model" {
    Ask Post "/v1/models/$Model/install" | Out-Null
    $m = Until 2400 { Ask Get /v1/models | ForEach-Object { $_ } | Where-Object id -eq $Model }
    if (!$m) { throw (Get-Content "$env:LOCALAPPDATA\org.polyzon.maker\packs\$Model\install.log" -Tail 15 -ErrorAction SilentlyContinue | Out-String) }
    "on $($m.device)"
}
$script:job = $null
Step 'make a model from a picture' {
    $j = Ask Post "/v1/jobs?model=$Model&title=Kitten&seed=42" (Get-Item picture.webp)
    $j = Until 2400 { $j = Ask Get "/v1/jobs/$($j.id)"; if ($j.state -in 'succeeded', 'failed', 'cancelled', 'interrupted') { $j } }
    if ($j.state -ne 'succeeded') { throw "$($j.state) $($j.error) $($j.detail)" }
    $script:job = $j.id
    "$($j.seconds) s, $($j.peak_mb) MB, notes: $($j.notes)"
}
Step 'print files' {
    Ask Post "/v1/jobs/$script:job/prepare?height=80" | Out-Null # the answer says only that the window began
    $folder = "$env:LOCALAPPDATA\org.polyzon.maker\jobs\$script:job"
    $files = Until 300 { $f = @(Get-Item "$folder\print.stl", "$folder\print.3mf" -ErrorAction Stop | Where-Object Length -gt 0); if ($f.Count -eq 2) { $f } }
    if (!$files) { throw "no print files after 5 minutes: $((Get-ChildItem $folder).Name -join ', ')" }
    ($files | ForEach-Object { "$($_.Name) $([int]($_.Length / 1KB)) KB" }) -join ', '
}
Step 'uninstall' {
    Get-Process polyzon-maker -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2
    Start-Process "$env:LOCALAPPDATA\Polyzon Maker\uninstall.exe" /S -Wait; Start-Sleep 5
    if (Test-Path $app) { throw 'the program is still there' }
    "jobs kept: $(Test-Path "$env:LOCALAPPDATA\org.polyzon.maker\jobs")"
}
if ($failed.Count) { "failed: $($failed -join ', ')"; exit 1 }
