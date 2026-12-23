# weave:plugins-integrations-remote
# Windows PowerShell 5.1 only. Credentials stay in the Windows process.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Address,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$CertificateSha256,
    [ValidatePattern('^[a-zA-Z0-9-]{1,15}$')][string]$LocalAccountHost,
    [switch]$IdentifyOnly,
    [switch]$LoopbackFixture,
    [ValidateRange(1,65535)][int]$Port = 5986
)
$ErrorActionPreference = 'Stop'
$stage = 'INPUT'
$credential = $null
$client = $null
try {
    $ip = [IPAddress]::Parse($Address)
    if ($ip.AddressFamily -ne 'InterNetwork' -or $ip.ToString() -cne $Address) { throw 'Invalid IP' }
    if ($Port -ne 5986 -and -not [IPAddress]::IsLoopback($ip)) { throw 'Unexpected port' }
    if ($LoopbackFixture -and ($Address -ne '127.0.0.1' -or $IdentifyOnly)) { throw 'Local fixture required' }
    $endpoint = [Uri]"https://${Address}:$Port/wsman"
    $stage = 'CLIENT'
    Add-Type -AssemblyName System.Net.Http
    # Bind one independently verified certificate to one URI for this client only.
    # The exact leaf identifies the host in this mode. Never learn a pin from the wire.
    Add-Type -ReferencedAssemblies System.Net.Http,System,System.Core -TypeDefinition @'
using System;
using System.Net.Http;
using System.Net.Security;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

public sealed class OverviewIdentity {
    readonly Uri endpoint;
    readonly string fingerprint;
    public bool Verified { get; private set; }
    public OverviewIdentity(Uri endpoint, string fingerprint) {
        this.endpoint = endpoint;
        this.fingerprint = fingerprint;
    }
    bool Validate(HttpRequestMessage request, X509Certificate2 cert, X509Chain chain, SslPolicyErrors errors) {
        Verified = false;
        if (request.RequestUri != endpoint || cert == null || chain == null ||
            (errors & SslPolicyErrors.RemoteCertificateNotAvailable) != 0 ||
            chain.ChainElements.Count != 1 || cert.Subject != cert.Issuer ||
            DateTime.Now < cert.NotBefore || DateTime.Now > cert.NotAfter) return false;
        foreach (var status in chain.ChainStatus)
            if (status.Status != X509ChainStatusFlags.UntrustedRoot &&
                status.Status != X509ChainStatusFlags.NoError) return false;
        var eku = cert.Extensions["2.5.29.37"];
        if (eku != null && new X509EnhancedKeyUsageExtension(eku, eku.Critical)
            .EnhancedKeyUsages["1.3.6.1.5.5.7.3.1"] == null) return false;
        var digest = cert.GetCertHashString(HashAlgorithmName.SHA256);
        Verified = String.Equals(digest, fingerprint, StringComparison.OrdinalIgnoreCase);
        return Verified;
    }
    public void Attach(HttpClientHandler handler) {
        handler.ServerCertificateCustomValidationCallback = Validate;
    }
}
'@
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.UseProxy = $false
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $handler.UseDefaultCredentials = $false
    $handler.PreAuthenticate = $false
    $identity = [OverviewIdentity]::new($endpoint, $CertificateSha256)
    $identity.Attach($handler)
    if ($IdentifyOnly) {
        $xml = @'
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
  <s:Header/>
  <s:Body><Identify xmlns="http://schemas.dmtf.org/wbem/wsman/identity/1/wsmanidentity.xsd"/></s:Body>
</s:Envelope>
'@
    } else {
        if (-not $LoopbackFixture) {
            $stage = 'PROMPT_OWNER'
            . "$PSScriptRoot\credential-owner.ps1"
            $owner = New-ProbeCredentialOwner
            try {
                $stage = 'CREDENTIAL_CANCELLED'
                $hint = if ($LocalAccountHost) { "Enter username only. Local account on $LocalAccountHost." } else { 'Cancel to stop.' }
                [Console]::Error.WriteLine('WAITING_FOR_INPUT')
                $credential = Microsoft.PowerShell.Security\Get-Credential -Message "JanusX Remote - one read-only Windows overview from $Address (HTTPS $Port). $hint"
                if (-not $credential -or $credential.Password.Length -eq 0) { throw 'Cancelled' }
            } finally {
                $owner.Dispose()
            }
            [Console]::Error.WriteLine('INPUT_COMPLETE')
            $stage = 'ACCOUNT_HOST'
            $networkCredential = Get-ProbeNetworkCredential $credential $LocalAccountHost
            $stage = 'CLIENT'
            $cache = [Net.CredentialCache]::new()
            $cache.Add($endpoint, 'Negotiate', $networkCredential)
            $handler.Credentials = $cache
        }
        $id = 'uuid:' + [guid]::NewGuid().ToString()
        # A fixed WMI projection. No shell, user command, file or service access.
        $xml = @"
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"
 xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing"
 xmlns:e="http://schemas.xmlsoap.org/ws/2004/09/enumeration"
 xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd">
 <s:Header>
  <a:To>$endpoint</a:To>
  <w:ResourceURI s:mustUnderstand="true">http://schemas.microsoft.com/wbem/wsman/1/wmi/root/cimv2/*</w:ResourceURI>
  <a:ReplyTo><a:Address>http://schemas.xmlsoap.org/ws/2004/08/addressing/role/anonymous</a:Address></a:ReplyTo>
  <a:Action s:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2004/09/enumeration/Enumerate</a:Action>
  <w:MaxEnvelopeSize s:mustUnderstand="true">65536</w:MaxEnvelopeSize>
  <a:MessageID>$id</a:MessageID>
  <w:OperationTimeout>PT8S</w:OperationTimeout>
 </s:Header>
 <s:Body><e:Enumerate>
  <w:OptimizeEnumeration/><w:MaxElements>2</w:MaxElements>
  <w:Filter Dialect="http://schemas.microsoft.com/wbem/wsman/1/WQL">SELECT CSName,Version,FreePhysicalMemory,NumberOfProcesses FROM Win32_OperatingSystem</w:Filter>
 </e:Enumerate></s:Body>
</s:Envelope>
"@
    }
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(14)
    $client.MaxResponseContentBufferSize = 65536
    $body = [System.Net.Http.StringContent]::new($xml, [Text.Encoding]::UTF8, 'application/soap+xml')
    $stage = 'TLS_OR_TRANSPORT'
    $response = $client.PostAsync($endpoint, $body).GetAwaiter().GetResult()
    if (-not $identity.Verified) { throw 'Unverified server' }
    $stage = 'HTTP_' + [int]$response.StatusCode
    if ([int]$response.StatusCode -eq 401 -and -not $IdentifyOnly) {
        # Never print the authentication challenge or the supplied identity.
        $offered = $response.Headers.WwwAuthenticate.Scheme -contains 'Negotiate'
        [Console]::Error.WriteLine("NEGOTIATE_OFFERED=$offered")
    }
    if (-not $response.IsSuccessStatusCode) { throw 'Request failed' }
    $stage = 'INVALID_REPLY'
    $reader = [Xml.XmlReader]::Create($response.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
    $doc = [xml]::new()
    $doc.XmlResolver = $null
    try { $doc.Load($reader) } finally { $reader.Dispose() }
    $ns = [Xml.XmlNamespaceManager]::new($doc.NameTable)
    $ns.AddNamespace('s', 'http://www.w3.org/2003/05/soap-envelope')
    $ns.AddNamespace('i', 'http://schemas.dmtf.org/wbem/wsman/identity/1/wsmanidentity.xsd')
    $ns.AddNamespace('a', 'http://schemas.xmlsoap.org/ws/2004/08/addressing')
    $ns.AddNamespace('e', 'http://schemas.xmlsoap.org/ws/2004/09/enumeration')
    $ns.AddNamespace('w', 'http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd')
    if ($IdentifyOnly) {
        if (-not $doc.SelectSingleNode('/s:Envelope/s:Body/i:IdentifyResponse/i:ProtocolVersion', $ns)) { throw 'Not WS-Management' }
        [pscustomobject]@{ verified = $true; wsman = $true; credentials = $false } | ConvertTo-Json -Compress
    } else {
        if ($doc.SelectSingleNode('/s:Envelope/s:Header/a:RelatesTo', $ns).InnerText -ne $id) { throw 'Wrong operation' }
        $rows = $doc.SelectNodes('/s:Envelope/s:Body/e:EnumerateResponse/w:Items/*[local-name()="Win32_OperatingSystem"]', $ns)
        if ($rows.Count -ne 1) { throw 'Expected one result' }
        $row = $rows.Item(0)
        foreach ($field in 'CSName','Version','FreePhysicalMemory','NumberOfProcesses') {
            $nodes = $row.SelectNodes("*[local-name()='$field']")
            if ($nodes.Count -ne 1 -or [string]::IsNullOrWhiteSpace($nodes.Item(0).InnerText)) { throw 'Missing or duplicate field' }
        }
        [pscustomobject]@{
            computer = [string]$row.CSName
            version = [string]$row.Version
            freeKiB = [long]$row.FreePhysicalMemory
            processes = [int]$row.NumberOfProcesses
        } | ConvertTo-Json -Compress
    }
} catch {
    [pscustomobject]@{ failure = $stage } | ConvertTo-Json -Compress
    exit 1
} finally {
    if ($client) { $client.Dispose() }
    if ($credential) { $credential.Password.Dispose() }
}
