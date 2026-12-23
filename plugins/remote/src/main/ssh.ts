import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Client, type ClientChannel, type SFTPWrapper } from 'ssh2'
import type { Target } from '../shared'
import { digest, fail, RemoteError } from './policy'
import { encodeScript } from './windows'

export type Shell = {
  run(script: string, data: unknown, signal: AbortSignal): Promise<string>
  sftp(signal: AbortSignal): Promise<boolean>
  transfer?(path: string, bytes: number | Buffer, signal: AbortSignal): Promise<Buffer>
  close(): void
}
type Check = (fingerprint: string, signal: AbortSignal) => Promise<boolean>
export type Dial = (target: Target, password: string, check: Check, lost: () => void, signal: AbortSignal) => Promise<Shell>

async function pin(path: string, value: string, check: Check, signal: AbortSignal) {
  const read = async () => {
    try { return await readFile(path, 'utf8') }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') fail('PIN_STORAGE') }
  }
  let known = await read()
  if (known === undefined) {
    if (!await check(value, signal) || signal.aborted) fail('CANCELLED')
    try { await writeFile(path, value, { flag: 'wx', mode: 0o600 }) }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') fail('PIN_STORAGE') }
    // Concurrent connections can only trust the key that won exclusive creation.
    known = await read()
  }
  if (known !== value) fail('HOST_CHANGED')
}

export function sshDial(directory: string): Dial {
  return async (target, password, check, lost, signal) => {
    if (signal.aborted) fail('CANCELLED')
    const connection = new Client()
    // ssh2 retains the authentication method for the lifetime of the connection.
    // Its object-form password method accepts a buffer that can be wiped after the handshake.
    const secret = Buffer.from(password, 'utf8')
    const attempts = [{ type: 'password' as const, username: target.username, password: secret }]
    const pinPath = join(directory, digest(JSON.stringify([target.host, target.port])) + '.hostkey')
    const life = new AbortController()
    const shell = new SshShell(connection, life.signal)
    return new Promise<Shell>((resolve, reject) => {
      let connected = false
      const stop = (code: string) => {
        if (life.signal.aborted) return
        secret.fill(0)
        life.abort()
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        connection.destroy()
        if (connected) lost()
        else reject(new RemoteError(code))
      }
      const cancel = () => stop('CANCELLED')
      let timer = setTimeout(() => stop('SSH_TIMEOUT'), 12_000)
      signal.addEventListener('abort', cancel, { once: true })
      connection.on('error', e => stop((e as { level?: string }).level === 'client-authentication' ? 'AUTH' : 'SSH_UNAVAILABLE'))
      connection.once('close', () => stop('DISCONNECTED'))
      connection.once('ready', () => {
        secret.fill(0)
        clearTimeout(timer)
        if (life.signal.aborted) return
        connected = true
        resolve(shell)
      })
      try {
        connection.connect({
          host: target.host, port: target.port, username: target.username,
          authHandler: attempts, readyTimeout: 0, keepaliveInterval: 15000, keepaliveCountMax: 2,
          hostVerifier(key: Buffer, verify: (accepted: boolean) => void) {
            clearTimeout(timer)
            timer = setTimeout(() => stop('SSH_TIMEOUT'), 90_000)
            const fingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
            void pin(pinPath, fingerprint, check, life.signal).then(() => {
              if (life.signal.aborted) return
              clearTimeout(timer)
              if (!connected) timer = setTimeout(() => stop('SSH_TIMEOUT'), 12_000)
              verify(true)
            }).catch(e => {
              if (life.signal.aborted) return
              stop(e instanceof RemoteError ? e.message : 'PIN_STORAGE')
            })
          },
        })
      } catch { stop('SSH_UNAVAILABLE') }
    })
  }
}

class SshShell implements Shell {
  constructor(private client: Client, private life: AbortSignal) {}
  close() { this.client.destroy() }

  async sftp(signal: AbortSignal): Promise<boolean> {
    const cancel = AbortSignal.any([signal, this.life, AbortSignal.timeout(4500)])
    if (cancel.aborted) return false
    return new Promise(resolve => {
      const stop = () => resolve(false)
      cancel.addEventListener('abort', stop, { once: true })
      this.client.sftp((error, sftp: SFTPWrapper) => {
        cancel.removeEventListener('abort', stop)
        if (sftp) { sftp.on('error', () => {}); sftp.end() }
        resolve(!error && !cancel.aborted)
      })
    })
  }

  // A numeric argument reads exactly that many bytes. A buffer always creates a new temporary file.
  async transfer(path: string, bytes: number | Buffer, signal: AbortSignal): Promise<Buffer> {
    const timeout = AbortSignal.timeout(120_000)
    const cancel = AbortSignal.any([signal, this.life, timeout])
    if (cancel.aborted) fail('CANCELLED')
    const upload = Buffer.isBuffer(bytes)
    const value = typeof bytes === 'number' ? Buffer.alloc(bytes) : bytes
    return new Promise((resolve, reject) => {
      let channel: SFTPWrapper | undefined
      let done = false
      const finish = (error?: string) => {
        if (done) return
        done = true
        cancel.removeEventListener('abort', stop)
        try { channel?.end() } catch { /* The transport may have closed. */ }
        if (error) reject(new RemoteError(error))
        else resolve(value)
      }
      const stop = () => finish(timeout.aborted ? 'TIMEOUT' : this.life.aborted ? 'DISCONNECTED' : 'CANCELLED')
      const failed = () => finish('SFTP_FAILED')
      cancel.addEventListener('abort', stop, { once: true })
      this.client.sftp((error, sftp) => {
        if (error) return finish('NO_SFTP')
        channel = sftp
        sftp.on('error', failed).once('close', failed)
        if (done) { sftp.end(); return }
        // Absolute Windows drive paths on the Windows OpenSSH SFTP subsystem.
        sftp.open('/' + path.replaceAll('\\', '/'), upload ? 'wx' : 'r', (e, handle) => {
          if (e || done) return failed()
          const next = (offset: number) => {
            if (done) return
            const length = Math.min(32768, value.length - offset)
            if (!length) return sftp.close(handle, err => err ? failed() : finish())
            if (upload) sftp.write(handle, value, offset, length, offset, err => err ? failed() : next(offset + length))
            else sftp.read(handle, value, offset, length, offset, (err, n) => {
              if (err || !n || n > length) return failed()
              next(offset + n)
            })
          }
          next(0)
        })
      })
    })
  }

  async run(script: string, data: unknown, signal: AbortSignal): Promise<string> {
    const command = encodeScript(script)
    const timeout = AbortSignal.timeout(12000)
    const cancel = AbortSignal.any([signal, this.life, timeout])
    if (cancel.aborted) fail('CANCELLED')
    return new Promise((resolve, reject) => {
      let stream: ClientChannel | undefined
      let done = false, bytes = 0
      const chunks: Buffer[] = []
      const finish = (error?: string) => {
        if (done) return
        done = true
        cancel.removeEventListener('abort', stop)
        if (!error) resolve(Buffer.concat(chunks).toString('utf8').trim())
        else {
          reject(new RemoteError(error))
          try { stream?.close() } catch { /* the socket may have closed */ }
        }
      }
      const stop = () => finish(timeout.aborted ? 'TIMEOUT' : this.life.aborted ? 'DISCONNECTED' : 'CANCELLED')
      cancel.addEventListener('abort', stop, { once: true })
      this.client.exec(command, (error, channel) => {
        if (error) return finish('SSH_EXEC')
        stream = channel
        channel.on('error', () => finish('SSH_EXEC'))
        if (done) { channel.close(); return }
        channel.on('data', (chunk: Buffer) => {
          if (done) return
          bytes += chunk.length
          if (bytes > 256 * 1024) return finish('OUTPUT_LIMIT')
          chunks.push(chunk)
        })
        // Never return raw stderr. It can contain command output, local paths and private values.
        channel.stderr.on('data', (chunk: Buffer) => {
          bytes += chunk.length
          if (bytes > 256 * 1024) finish('OUTPUT_LIMIT')
        })
        channel.on('close', (code: number | undefined) => finish(code === 0 ? undefined : 'SSH_EXEC'))
        channel.end(Buffer.from(JSON.stringify(data), 'utf8').toString('base64'))
      })
    })
  }
}
