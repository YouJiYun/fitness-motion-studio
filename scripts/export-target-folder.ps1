param([ValidateSet('Inspect','Optional','Private','Fallback','Create','Pick','Save','Play')] [string]$Operation)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
if ($Operation -in 'Pick','Save') {
    Add-Type -AssemblyName System.Windows.Forms
    $owner = New-Object Windows.Forms.Form
    $dialog = if ($Operation -eq 'Pick') { New-Object Windows.Forms.FolderBrowserDialog } else { New-Object Windows.Forms.SaveFileDialog }
    try {
        $owner.TopMost = $true
        $owner.ShowInTaskbar = $false
        $owner.Opacity = 0
        $owner.Show()
        $owner.Activate()
        if ($Operation -eq 'Pick') {
            $dialog.Description = 'Select or create the folder for exported videos'
            $dialog.ShowNewFolderButton = $true
        } else {
            $dialog.Filter = 'MP4 video (*.mp4)|*.mp4'
            $dialog.DefaultExt = 'mp4'
            $dialog.OverwritePrompt = $true
            $dialog.InitialDirectory = [Environment]::GetFolderPath('MyDocuments')
            $dialog.FileName = [IO.Path]::GetFileName($env:MOTION_TARGET_PATH)
        }
        if ($dialog.ShowDialog($owner) -eq [Windows.Forms.DialogResult]::OK) {
            if ($Operation -eq 'Pick') { [Console]::Write($dialog.SelectedPath) }
            else { [Console]::Write($dialog.FileName) }
        }
    } finally { $dialog.Dispose(); $owner.Dispose() }
    exit
}

$path = $env:MOTION_TARGET_PATH
$root = [IO.Path]::GetPathRoot($path)
if ((New-Object IO.DriveInfo($root)).DriveType -ne [IO.DriveType]::Fixed) { throw 'Not a local fixed drive' }
# A SUBST drive can alias a forbidden directory without a reparse point.
Add-Type -Namespace Motion -Name Volume -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern uint QueryDosDevice(string name, System.Text.StringBuilder target, int length);
'@
$device = New-Object Text.StringBuilder 4096
if (![Motion.Volume]::QueryDosDevice($root.Substring(0,2),$device,$device.Capacity) -or
    $device.ToString() -notmatch '^\\Device\\HarddiskVolume[0-9]+$') { throw 'Aliased drive' }
$cursor = $root
if ($Operation -in 'Private','Fallback') {
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true,$false)
    $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
}
foreach ($part in $path.Substring($root.Length).Split('\')) {
    $cursor = [IO.Path]::Combine($cursor,$part)
    try { $attrs = [IO.File]::GetAttributes($cursor) }
    catch [IO.DirectoryNotFoundException],[IO.FileNotFoundException] {
        if ($Operation -eq 'Optional') { [Console]::Write('missing'); exit }
        if ($Operation -eq 'Private' -or ($Operation -eq 'Fallback' -and $cursor -eq $path)) {
            [void][IO.Directory]::CreateDirectory($cursor,$acl)
        } elseif ($Operation -eq 'Create') {
            [void][IO.Directory]::CreateDirectory($cursor)
        } else { throw }
        $attrs = [IO.File]::GetAttributes($cursor)
    }
    if ($Operation -eq 'Play') {
        if ([IO.Path]::GetExtension($path) -ine '.mp4') { throw 'Expected MP4' }
        $start = New-Object Diagnostics.ProcessStartInfo
        $start.FileName = $path
        $start.UseShellExecute = $true
        $start.Verb = 'open'
        [void][Diagnostics.Process]::Start($start)
    }
    if ($attrs -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point' }
}
if ($Operation -in 'Private','Fallback') {
    [IO.Directory]::SetAccessControl($path,$acl)
}
