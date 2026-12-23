// weave:plugins-integrations-remote
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:https'
import test from 'node:test'
import { promisify } from 'node:util'
import { generate } from 'selfsigned'
import { createGrant, markerTool, openBridge, tool } from '../../scripts/plugins/remote-probe/bridge.mjs'
import { readWindows, selectTarget, verifyComputer } from '../../scripts/plugins/remote-probe/windows.mjs'

const sample = { version: '10.0.1', freeKiB: 1024, processes: 3 }
const query = { name: tool, arguments: { target: 'A' }, _meta: { threadId: 'one' } }
function denied(result, reason) {
  assert.deepEqual(result, { isError: true, content: [{ type: 'text', text: reason }] })
}

test('default is local, remote requires one explicit host and expected identity', () => {
  assert.equal(selectTarget([]).target, 'LOCAL')
  const args = ['--winrm-https', 'test.example', '--expect-computer', 'TEST']
  assert.deepEqual(selectTarget(args), { host: 'test.example', expected: 'TEST', target: 'AUTHORIZED', port: 5986 })
  for (const host of ['*', 'a,b', 'http://test.example', 'a:5985', 'x;echo', '', '999.999.999.999']) {
    assert.throws(() => selectTarget(['--winrm-https', host, '--expect-computer', 'TEST']))
  }
  assert.throws(() => selectTarget(args.slice(0, 2)))
  assert.throws(() => selectTarget([...args, '--password', 'forbidden']))
  assert.throws(() => selectTarget([...args, '--winrm-https', 'different.example']))
  assert.throws(() => selectTarget([...args, '--expect-computer', 'OTHER']))
})

test('computer identity is checked before releasing the limited result', () => {
  const output = JSON.stringify({ ...sample, computer: 'WIN-TEST' })
  assert.deepEqual(verifyComputer(output, 'win-test'), sample)
  assert.throws(() => verifyComputer(output, 'WIN-OTHER'), { name: 'HostMismatch' })
  assert.throws(() => verifyComputer('{}', 'WIN-TEST'), { name: 'HostMismatch' })
})

test('the certificate-specific path requires one checked IP, pin and expected machine', () => {
  const pin = 'ac'.repeat(32)
  const args = ['--winrm-https', '192.0.2.1', '--expect-computer', 'TEST', '--verified-cert-sha256']
  assert.equal(selectTarget([...args, pin]).pin, pin)
  for (const malformed of ['', 'ab'.repeat(20), 'Z'.repeat(64), pin + '0']) {
    assert.throws(() => selectTarget([...args, malformed]))
  }
  assert.throws(() => selectTarget(['--verified-cert-sha256', pin]))
  assert.throws(() => selectTarget([...args, pin, '--verified-cert-sha256', pin]))
  assert.throws(() => selectTarget(['--winrm-https', 'test.example', ...args.slice(2), pin]))
  assert.throws(() => selectTarget([...args, pin, '--password', 'forbidden']))
})

test('a confirmed local account host permits only the exact pinned computer or its explicit NetBIOS name', () => {
  const name = 'long-example-pc2'
  const short = 'long-example-pc'
  const addr = ['--winrm-https', '192.0.2.1', '--expect-computer', name]
  const args = [...addr, '--verified-cert-sha256', 'ab'.repeat(32)]
  const alias = ['--local-account-host', short]
  const { expected, accountHost } = selectTarget([...args, ...alias])
  const reply = computer => JSON.stringify({ ...sample, computer })
  assert.equal(accountHost, short)
  assert.deepEqual(verifyComputer(reply(name), expected, accountHost), sample)
  assert.deepEqual(verifyComputer(reply(short.toUpperCase()), expected, accountHost), sample)
  assert.throws(() => verifyComputer(reply(short), expected), { name: 'HostMismatch' })
  assert.throws(() => verifyComputer(reply(short + '3'), expected, accountHost), { name: 'HostMismatch' })
  assert.throws(() => selectTarget([...addr, ...alias]))
  assert.throws(() => selectTarget([...args, ...alias, ...alias]))
  for (const value of ['', '*', 'long-example', 'different', name]) {
    assert.throws(() => selectTarget([...args, '--local-account-host', value]))
  }
})

test('a verified account host qualifies a bare name once and rejects a conflicting account locally',
  { skip: process.platform !== 'win32' }, async () => {
    const script = String.raw`
      $ErrorActionPreference = 'Stop'
      . ./scripts/plugins/remote-probe/credential-owner.ps1
      $empty = [Security.SecureString]::new()
      foreach ($name in 'reader','TEST\reader') {
        $account = Get-ProbeNetworkCredential ([PSCredential]::new($name, $empty)) 'test'
        if ($account.Domain -cne 'test' -or $account.UserName -cne 'reader') { throw 'Unexpected account' }
        $endpoint = [Uri]'https://192.0.2.1:5986/wsman'
        $cache = [Net.CredentialCache]::new()
        $cache.Add($endpoint, 'Negotiate', $account)
        if ($cache.GetCredential($endpoint, 'Negotiate') -ne $account -or
            $cache.GetCredential($endpoint, 'Basic') -or
            $cache.GetCredential([Uri]'https://192.0.2.2:5986/wsman', 'Negotiate')) { throw 'Unexpected credential scope' }
      }
      $unbound = Get-ProbeNetworkCredential ([PSCredential]::new('reader', $empty)) ''
      if ($unbound.Domain) { throw 'Unexpected auto-completion' }
      foreach ($name in 'OTHER\reader','reader@example.com','TEST\OTHER\reader','TEST\','TEST/reader') {
        try { $null = Get-ProbeNetworkCredential ([PSCredential]::new($name, $empty)) 'test' }
        catch { if ($_.Exception.Message -eq 'Expected a local account') { continue }; throw }
        throw 'Should reject conflicting account'
      }
      $empty.Dispose()
      [Console]::WriteLine('CHECKED')
    `
    const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 12000 })
    assert.equal(stdout.trim(), 'CHECKED')
  })

// Resolve the Windows PowerShell 5.1 console host's actual owner without ever
// invoking a credential dialog. Never show a modal if that owner is external.
const ownerTest = `
  $ErrorActionPreference = 'Stop'
  . ./scripts/plugins/remote-probe/credential-owner.ps1
  $owner = New-ProbeCredentialOwner
  $dialog = [Windows.Forms.Form]::new()
  try {
    $flags = [Reflection.BindingFlags]'Instance,Static,NonPublic,Public'
    $assembly = [AppDomain]::CurrentDomain.GetAssemblies() |
      Where-Object { $_.GetName().Name -eq 'Microsoft.PowerShell.ConsoleHost' } | Select-Object -First 1
    $resolve = $assembly.GetType('Microsoft.PowerShell.ConsoleHostUserInterface').GetMethod('GetMainWindowHandle', $flags)
    $ui = $host.UI
    $console = $ui.GetType().GetFields($flags) | Where-Object { $_.FieldType.Name -eq 'PSHostUserInterface' } |
      ForEach-Object { $_.GetValue($ui) } | Select-Object -First 1
    $resolved = $resolve.Invoke($console, @())
    if ($resolved -ne $owner.Handle -or $resolved -ne (Get-Process -Id $PID).MainWindowHandle) { throw 'External owner' }
    if (-not $owner.TopMost) { throw 'Dialog may be hidden behind the launcher' }
    $dialog.Opacity = 0
    $dialog.ShowInTaskbar = $false
    $dialog.Add_Shown({
      [Console]::WriteLine('ISOLATED')
      if ($cancel) { $dialog.DialogResult = 'Cancel' }
    })
    if ($dialog.ShowDialog($owner) -ne 'Cancel') { throw 'Unexpected dialog result' }
  } finally {
    $dialog.Dispose()
    $owner.Dispose()
  }
  if (-not $owner.IsDisposed) { throw 'Leaked owner' }
  [Console]::WriteLine('DISPOSED')
`

test('hidden PowerShell keeps modal ownership in its child on cancellation, timeout and termination',
  { skip: process.platform !== 'win32', timeout: 45000 }, async t => {
    for (const mode of ['cancel', 'timeout', 'terminate']) {
      const args = ['-NoProfile', '-STA', '-NonInteractive', '-Command', '$cancel = $' + (mode === 'cancel') + '\n' + ownerTest]
      const child = spawn('powershell.exe', args, { windowsHide: true, timeout: 12000 })
      t.after(() => { if (child.exitCode === null && !child.killed) child.kill() })
      let stdout = ''
      let stderr = ''
      child.stderr.on('data', chunk => { stderr += chunk })
      child.stdout.on('data', chunk => {
        stdout += chunk
        if (!stdout.includes('ISOLATED')) return
        if (mode === 'timeout') setTimeout(() => child.kill(), 100)
        if (mode === 'terminate') child.kill()
      })
      const [status, signal] = await once(child, 'close')
      assert.equal(stderr, '')
      assert.match(stdout, /ISOLATED/)
      if (mode === 'cancel') {
        assert.equal(status, 0)
        assert.match(stdout, /DISPOSED/)
      } else {
        assert.equal(signal, 'SIGTERM')
        assert.doesNotMatch(stdout, /DISPOSED/)
      }
    }
  })

test('per-client TLS identity rejects a changed leaf before HTTP and never follows a redirect',
  { skip: process.platform !== 'win32', timeout: 60000 }, async t => {
    const { cert, private: key } = await generate([{ name: 'commonName', value: 'test fixture' }], {
      extensions: [{ name: 'basicConstraints', cA: false }, { name: 'extKeyUsage', serverAuth: true }],
    })
    const pin = new X509Certificate(cert).fingerprint256.replaceAll(':', '')
    const requests = []
    const server = createServer({ key, cert }, (req, res) => {
      requests.push([req.method, req.url, !!req.headers.authorization])
      req.resume()
      if (requests.length > 1) return res.writeHead(307, { Location: '/nowhere' }).end()
      res.setHeader('Content-Type', 'application/soap+xml')
      res.end('<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body>' +
        '<i:IdentifyResponse xmlns:i="http://schemas.dmtf.org/wbem/wsman/identity/1/wsmanidentity.xsd">' +
        '<i:ProtocolVersion>fixture</i:ProtocolVersion></i:IdentifyResponse></s:Body></s:Envelope>')
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => { server.close(); server.closeAllConnections() })
    const identify = fingerprint => promisify(execFile)('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-File', 'scripts/plugins/remote-probe/pinned-overview.ps1',
      '-Address', '127.0.0.1', '-CertificateSha256', fingerprint, '-Port', String(server.address().port), '-IdentifyOnly',
    ], { windowsHide: true, timeout: 17000 })
    await assert.rejects(identify('0'.repeat(64)), e => JSON.parse(e.stdout).failure === 'TLS_OR_TRANSPORT')
    assert.deepEqual(requests, [])
    assert.deepEqual(JSON.parse((await identify(pin)).stdout), { verified: true, wsman: true, credentials: false })
    await assert.rejects(identify(pin), e => JSON.parse(e.stdout).failure === 'HTTP_307')
    assert.deepEqual(requests, [['POST', '/wsman', false], ['POST', '/wsman', false]])
  })

test('the reversible action is local-only and never offered by the remote grant', async () => {
  const selected = selectTarget(['--local-marker'])
  assert.deepEqual(selected, { target: 'LOCAL', localMarker: true })
  const args = ['--winrm-https', 'test.example', '--expect-computer', 'TEST']
  assert.throws(() => selectTarget(['--local-marker', ...args]))
  assert.throws(() => selectTarget([...args, '--local-marker']))
  const marker = createGrant(selected)
  const remote = createGrant()
  assert.equal(marker.tool, markerTool)
  assert.equal(remote.tool, tool)
  let calls = 0
  const run = () => { calls++; return { separateProcess: true, matched: true, cleared: true } }
  assert.throws(() => marker.authorize('one', 'AUTHORIZED', run))
  marker.authorize('one', 'LOCAL', run)
  remote.authorize('one', 'AUTHORIZED', run)
  const action = { ...query, name: markerTool, arguments: { target: 'LOCAL' } }
  const offBox = { ...action, arguments: { target: 'AUTHORIZED' } }
  denied(await remote.call(offBox), 'NOT_ALLOWED')
  denied(await marker.call(offBox), 'NOT_ALLOWED')
  denied(await marker.call({ ...action, arguments: { target: 'LOCAL', host: 'test.example' } }), 'NOT_ALLOWED')
  assert.equal(calls, 0)
  assert.equal((await marker.call(action)).structuredContent.cleared, true)
  denied(await marker.call(action), 'ALREADY_ATTEMPTED')
  assert.equal(calls, 1)
})

test('loopback WS-Management projects four fields and rejects a reply for a different operation',
  { skip: process.platform !== 'win32', timeout: 45000 }, async t => {
    const { cert, private: key } = await generate([{ name: 'commonName', value: 'local test' }])
    const pin = new X509Certificate(cert).fingerprint256.replaceAll(':', '')
    const sent = []
    const server = createServer({ key, cert }, async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      sent.push({ method: req.method, path: req.url, auth: !!req.headers.authorization, body })
      if (sent.length === 3) return res.writeHead(401, { 'WWW-Authenticate': 'Negotiate, Basic realm="fixture"' }).end()
      const id = sent.length === 1 ? body.match(/<a:MessageID>([^<]+)</)?.[1] : 'uuid:unrelated'
      res.setHeader('Content-Type', 'application/soap+xml')
      res.end(`<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"
        xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing"
        xmlns:e="http://schemas.xmlsoap.org/ws/2004/09/enumeration"
        xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd">
        <s:Header><a:RelatesTo>${id}</a:RelatesTo></s:Header>
        <s:Body><e:EnumerateResponse><w:Items>
        <p:Win32_OperatingSystem xmlns:p="http://schemas.microsoft.com/wbem/wsman/1/wmi/root/cimv2/Win32_OperatingSystem">
          <p:CSName>TEST</p:CSName><p:Version>10.0.1</p:Version>
          <p:FreePhysicalMemory>1024</p:FreePhysicalMemory><p:NumberOfProcesses>3</p:NumberOfProcesses>
          <p:Other>must not reach the model</p:Other>
        </p:Win32_OperatingSystem>
        </w:Items><w:EndOfSequence/></e:EnumerateResponse></s:Body></s:Envelope>`)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => { server.close(); server.closeAllConnections() })
    const sampleLocal = () => promisify(execFile)('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-File', 'scripts/plugins/remote-probe/pinned-overview.ps1',
      '-Address', '127.0.0.1', '-CertificateSha256', pin, '-Port', String(server.address().port), '-LoopbackFixture',
    ], { windowsHide: true, timeout: 17000 })
    assert.deepEqual(verifyComputer((await sampleLocal()).stdout, 'TEST'), sample)
    await assert.rejects(sampleLocal(), e => JSON.parse(e.stdout).failure === 'INVALID_REPLY')
    await assert.rejects(sampleLocal(), e => JSON.parse(e.stdout).failure === 'HTTP_401' &&
      e.stderr.trim() === 'NEGOTIATE_OFFERED=True')
    assert.equal(sent.length, 3)
    for (const request of sent) {
      assert.equal(request.method, 'POST')
      assert.equal(request.path, '/wsman')
      assert.equal(request.auth, false)
      assert.match(request.body, />SELECT CSName,Version,FreePhysicalMemory,NumberOfProcesses FROM Win32_OperatingSystem</)
    }
  })

test('a marker test must prove process separation, readback and cleanup', async () => {
  for (const missing of ['separateProcess', 'matched', 'cleared']) {
    const grant = createGrant({ localMarker: true })
    const proof = { separateProcess: true, matched: true, cleared: true, [missing]: false }
    grant.authorize('one', 'LOCAL', () => proof)
    denied(await grant.call({ ...query, name: markerTool, arguments: { target: 'LOCAL' } }), 'READ_FAILED')
  }
})

test('a session grant cannot be freely selected, retargeted or restored', async () => {
  const grant = createGrant()
  let reads = 0
  const read = () => { reads++; return sample }
  denied(await grant.call(query), 'UNBOUND')
  grant.authorize('one', 'A', read)
  assert.throws(() => grant.authorize('two', 'B', read))
  for (const _meta of [undefined, {}, { threadId: 'two' }]) {
    denied(await grant.call({ ...query, _meta }), 'UNBOUND')
  }
  for (const args of [undefined, {}, [], { target: 'B' }, { target: 'A', threadId: 'one' }, { target: 'A', host: 'B' }]) {
    denied(await grant.call({ ...query, arguments: args }), 'NOT_ALLOWED')
  }
  denied(await grant.call({ ...query, name: 'remote_restart_service' }), 'NOT_ALLOWED')
  grant.revoke()
  assert.throws(() => grant.authorize('one', 'A', read))
  denied(await grant.call(query), 'REVOKED')
  assert.equal(reads, 0)
})

test('unauthenticated loopback requests and browser origins never reach the tool', async t => {
  const bridge = await openBridge()
  t.after(() => bridge.close())
  const entry = bridge.register(createGrant())
  for (const headers of [{}, { 'X-Probe-Grant': 'wrong' }, { ...entry.http_headers, Origin: 'https://example.org' }]) {
    assert.equal((await fetch(entry.url, { method: 'POST', headers })).status, 403)
  }
  assert.equal((await fetch(entry.url, { headers: entry.http_headers })).status, 405)
})

test('concurrent requests consume one attempt, detached panel recovers the exact snapshot', async () => {
  const grant = createGrant()
  const pending = Promise.withResolvers()
  let reads = 0
  grant.authorize('one', 'A', () => { reads++; return pending.promise })
  const panel = []
  const close = grant.subscribe(event => panel.push(event))
  const running = grant.call(query)
  close()
  denied(await grant.call(query), 'ALREADY_ATTEMPTED')
  pending.resolve(sample)
  const result = await running
  assert.equal(panel.length, 1)
  grant.subscribe(event => panel.push(event))
  assert.equal(panel[0].operationId, panel[1].operationId)
  assert.deepEqual(panel.map(e => e.state), ['running', 'completed'])
  assert.deepEqual(panel[1], result.structuredContent)
  assert.deepEqual(panel[1], JSON.parse(result.content[0].text))
  assert.equal(reads, 1)
})

test('revoking in flight aborts the read and discards even a late success', async () => {
  const grant = createGrant()
  const pending = Promise.withResolvers()
  let signal
  grant.authorize('one', 'A', abort => { signal = abort; return pending.promise })
  const panel = []
  grant.subscribe(e => panel.push(e))
  const running = grant.call(query)
  grant.revoke()
  assert.equal(signal.aborted, true)
  pending.resolve(sample)
  denied(await running, 'REVOKED')
  assert.deepEqual(panel.map(e => e.state), ['running'])
  assert.throws(() => grant.subscribe(() => {}))
})

test('failures never publish raw diagnostics or unexpected properties and cannot be retried', async () => {
  for (const [read, code] of [
    [() => { throw new Error('sensitive') }, 'READ_FAILED'],
    [() => { throw new DOMException('sensitive', 'TimeoutError') }, 'TIMEOUT'],
    [() => { throw new DOMException('sensitive', 'InputTimeout') }, 'INPUT_TIMEOUT'],
    [() => { throw new DOMException('sensitive', 'InputCancelled') }, 'INPUT_CANCELLED'],
    [() => { throw new DOMException('sensitive', 'Unauthorized') }, 'HTTP_401'],
    [() => verifyComputer('{"computer":"sensitive"}', 'test'), 'HOST_MISMATCH'],
    [() => ({ ...sample, extra: 'sensitive' }), 'READ_FAILED'],
    [() => ({ ...sample, processes: -1 }), 'READ_FAILED'],
    [() => ({}), 'READ_FAILED'],
  ]) {
    const grant = createGrant()
    grant.authorize('one', 'A', read)
    const panel = []
    grant.subscribe(e => panel.push(e))
    denied(await grant.call(query), code)
    assert.deepEqual(panel.map(e => e.state), ['running', 'failed'])
    assert.equal(panel[1].code, code)
    assert.doesNotMatch(JSON.stringify(panel), /sensitive/)
    denied(await grant.call(query), 'ALREADY_ATTEMPTED')
  }
})

test('native WinRM rejects an untrusted loopback TLS endpoint before any HTTP request',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const { cert, private: key } = await generate([{ name: 'commonName', value: 'localhost' }], {
      extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }] }],
    })
    let connections = 0
    let handshakes = 0
    let requests = 0
    const server = createServer({ key, cert }, (_req, res) => { requests++; res.writeHead(403).end() })
    server.on('connection', () => connections++)
    server.on('secureConnection', () => handshakes++)
    server.on('tlsClientError', () => handshakes++)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => { server.close(); server.closeAllConnections() })
    const config = { host: 'localhost', port: server.address().port, expected: 'LOCAL' }
    await assert.rejects(readWindows(config, new AbortController().signal), /Windows query failed/)
    assert.equal(connections, 1)
    assert.equal(handshakes, 1)
    assert.equal(requests, 0)
  })
