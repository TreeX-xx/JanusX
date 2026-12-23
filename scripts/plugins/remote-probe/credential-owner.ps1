# weave:plugins-integrations-remote
function Get-ProbeNetworkCredential([PSCredential]$Credential, [string]$LocalAccountHost) {
    if (-not $LocalAccountHost) { return $Credential.GetNetworkCredential() }

    # Use only a host supplied by the operator, never one learned from a challenge.
    $name = $Credential.UserName
    $prefix = $LocalAccountHost + '\'
    if ($name.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        $name = $name.Substring($prefix.Length)
    }
    if ([string]::IsNullOrWhiteSpace($name) -or $name -match '[\\/@]') { throw 'Expected a local account' }
    return [Net.NetworkCredential]::new($name, $Credential.Password, $LocalAccountHost)
}

# Windows PowerShell may otherwise take a visible ancestor (e.g. JanusX) as
# the modal owner. Only a window in the disposable probe may be disabled.
function New-ProbeCredentialOwner {
    Add-Type -AssemblyName System.Windows.Forms
    $owner = [System.Windows.Forms.Form]::new()
    try {
        $owner.Text = 'JanusX Remote'
        $owner.ControlBox = $false
        $owner.StartPosition = 'CenterScreen'
        # Keep the native prompt above the launcher without forcing keyboard focus.
        $owner.TopMost = $true
        $owner.Opacity = 0
        $owner.Show()
        # A hidden process launch can suppress the first ShowWindow call.
        if ([Diagnostics.Process]::GetCurrentProcess().MainWindowHandle -eq [IntPtr]::Zero) {
            $owner.Hide()
            $owner.Show()
        }
        if (-not $owner.Visible -or $owner.Handle -eq [IntPtr]::Zero -or
            [Diagnostics.Process]::GetCurrentProcess().MainWindowHandle -ne $owner.Handle) {
            throw 'Cannot isolate the Windows credential dialog'
        }
        return $owner
    } catch {
        $owner.Dispose()
        throw
    }
}
