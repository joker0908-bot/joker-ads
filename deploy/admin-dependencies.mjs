import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { hashBytes } from './production-entry.mjs'

export function adminLockSha256(admin) {
  try {
    return hashBytes(fs.readFileSync(path.join(admin, 'package-lock.json')))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

export function verifyAdmin(admin, asServiceUser = false) {
  function run(script, env) {
    const scriptPath = fileURLToPath(new URL('../scripts/' + script, import.meta.url))
    const options = { stdio: 'inherit', env: { ...process.env, ...env } }
    if (asServiceUser) execFileSync('runuser', ['-u', 'www', '--', process.execPath, scriptPath], options)
    else execFileSync(process.execPath, [scriptPath], options)
  }
  run('test-audit-security.mjs', { AUDIT_ADMIN_DIR: admin })
  run('test-ad-sync.mjs', { AD_SYNC_ADMIN_DIR: admin, AD_SYNC_BROWSER_BUNDLE: '' })
  run('test-audit-config.mjs', { AUDIT_ADMIN_DIR: admin })
}

function installAndVerifyAdmin(candidate) {
  execFileSync('chown', ['www:www', candidate])
  execFileSync('runuser', ['-u', 'www', '--', 'npm', 'ci', '--omit=dev', '--no-audit', '--no-fund',
    '--cache', path.join(candidate, '.npm'), '--prefer-offline', '--fetch-retries=3',
    '--fetch-retry-mintimeout=1000', '--fetch-retry-maxtimeout=5000', '--fetch-timeout=15000'],
  { cwd: candidate, stdio: 'inherit', timeout: 300_000 })
  verifyAdmin(candidate, true)
}

export function stageAdminDependencies(source, live, backup, installAndVerify = installAndVerifyAdmin) {
  const staging = fs.mkdtempSync(path.join(path.dirname(live), '.admin-dependencies-'))
  const candidate = path.join(staging, 'admin')
  const previous = path.join(backup, 'admin-dependencies')
  const moves = []
  const cleanup = () => fs.rmSync(staging, { recursive: true, force: true })
  try {
    fs.mkdirSync(candidate, { mode: 0o700 })
    for (const name of ['lib', 'public', 'server.mjs', 'package.json', 'package-lock.json']) {
      fs.cpSync(path.join(source, name), path.join(candidate, name), { recursive: true })
    }
    fs.chmodSync(staging, 0o711)
    installAndVerify(candidate)
    if (adminLockSha256(candidate) !== adminLockSha256(source)) throw new Error('隔离安装后后台锁文件发生变化')
    fs.mkdirSync(previous, { mode: 0o700 })
  } catch (error) {
    cleanup()
    throw error
  }

  function move(from, to) {
    fs.renameSync(from, to)
    moves.push({ from, to })
  }
  function replace(name) {
    const target = path.join(live, name)
    if (fs.lstatSync(target, { throwIfNoEntry: false })) move(target, path.join(previous, name))
    move(path.join(candidate, name), target)
  }

  return {
    activate() {
      replace('node_modules')
      replace('package.json')
    },
    // 后台启动及公网验收通过后才更新锁文件，之前中断可按旧锁重新安装。
    commitLock() {
      replace('package-lock.json')
    },
    rollback() {
      while (moves.length) {
        const { from, to } = moves.at(-1)
        fs.renameSync(to, from)
        moves.pop()
      }
    },
    cleanup,
  }
}
