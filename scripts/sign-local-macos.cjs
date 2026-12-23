'use strict'

// weave:desktop-platforms
// Pin a public certificate per Mac. Do not add a private CA to the trust store.
const { execFileSync } = require('node:child_process')
const { X509Certificate } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { homedir } = require('node:os')
const { join } = require('node:path')

const pin = join(homedir(), 'Library/Application Support/JanusX Local Signing/identity.pem')
const login = join(homedir(), 'Library/Keychains/login.keychain-db')

function localIdentity() {
  const cert = new X509Certificate(readFileSync(pin))
  if (cert.ca || !cert.keyUsage?.includes('1.3.6.1.5.5.7.3.3') ||
      Date.now() < Date.parse(cert.validFrom) || Date.now() > Date.parse(cert.validTo)) {
    throw new Error('Expected a current code signing certificate at ' + pin)
  }
  // security -v omits self-signed keys without a user trust override.
  const hash = cert.fingerprint.replaceAll(':', '')
  const identities = execFileSync('/usr/bin/security', ['find-identity', '-p', 'codesigning', login], { encoding: 'utf8' })
  if (!identities.split('\n').some(line => line.trim().split(/\s+/)[1] === hash)) {
    throw new Error('Login keychain has no signing identity matching ' + pin)
  }
  return hash
}

module.exports = async function signLocal(options) {
  // Builder 26 skips custom signers when discovery returns no trusted identity.
  // Its '-' placeholder must always be replaced with the pinned certificate.
  const identity = localIdentity()
  const { signAsync } = require('@electron/osx-sign')
  await signAsync({ ...options, identity, keychain: login, identityValidation: false })
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '-R', '=certificate leaf = H"' + identity + '"', options.app], { stdio: 'inherit' })
}

if (require.main === module) console.log('JanusX local signing identity', localIdentity())
