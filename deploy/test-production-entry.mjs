import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { adminLockSha256, stageAdminDependencies } from './admin-dependencies.mjs'
import { planRuntimeChanges } from './deploy-audit-release.mjs'
import {
  hashBytes, iosDownloadPath, legacyIosProfilePath, patchIosDownload, patchLegacyIosProfileLocation,
  patchProductionIndex, productionOrigin, verifyPublicEntries,
} from './production-entry.mjs'

const runtimeOps = [
  { target: '/opt/ads-king/najin-pay-bff.mjs', before: Buffer.from('同一版本'), data: '同一版本' },
  { target: '/opt/ads-king/admin/lib/live.mjs', before: Buffer.from('旧版本'), data: '新版本' },
  { target: '/opt/ads-king/admin/public/admin.js', before: Buffer.from('旧版本'), data: '新版本' },
  { target: '/www/server/panel/vhost/nginx/b12sl5x.cn.conf', before: Buffer.from('同一版本'), data: '同一版本' },
]
assert.deepEqual(planRuntimeChanges(runtimeOps), { changed: runtimeOps.slice(1, 3), services: ['ads-king-admin'], ingress: false })
assert.deepEqual(planRuntimeChanges(runtimeOps.map(op => ({ ...op, data: op.before.toString() }))), { changed: [], services: [], ingress: false })
assert.deepEqual(planRuntimeChanges([{ ...runtimeOps[0], data: '新版本' }, { ...runtimeOps[3], data: '新配置' }]).services, ['najin-pay'])
assert.equal(planRuntimeChanges([{ ...runtimeOps[3], data: '新配置' }]).ingress, true)

const depsFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-deps-test-'))
try {
  const source = path.join(depsFixture, 'source')
  const live = path.join(depsFixture, 'live')
  const backup = path.join(depsFixture, 'backup')
  for (const dir of [source, live, backup]) fs.mkdirSync(dir)
  for (const name of ['lib', 'public']) fs.mkdirSync(path.join(source, name))
  fs.writeFileSync(path.join(source, 'server.mjs'), '')
  fs.mkdirSync(path.join(live, 'node_modules'))
  const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8')
  const write = (dir, name, data) => fs.writeFileSync(path.join(dir, name), data)
  write(live, 'node_modules/version', '旧依赖')
  write(live, 'package.json', '旧清单')
  write(live, 'package-lock.json', '旧锁')
  write(source, 'package.json', '新清单')
  write(source, 'package-lock.json', '旧锁')
  const plan = (ops = []) => planRuntimeChanges(ops, adminLockSha256(source) !== adminLockSha256(live))
  assert.deepEqual(plan(), { changed: [], services: [], ingress: false })
  write(source, 'package-lock.json', '新锁')
  assert.deepEqual(plan(), { changed: [], services: ['ads-king-admin'], ingress: false })
  assert.deepEqual(plan(runtimeOps).services, ['ads-king-admin'])

  assert.throws(() => stageAdminDependencies(source, live, backup, () => { throw new Error('隔离验收失败') }), /隔离验收失败/)
  assert.equal(read(live, 'node_modules/version'), '旧依赖')
  assert.deepEqual(fs.readdirSync(depsFixture).sort(), ['backup', 'live', 'source'])

  const staged = stageAdminDependencies(source, live, backup, candidate => {
    fs.mkdirSync(path.join(candidate, 'node_modules'))
    write(candidate, 'node_modules/version', '新依赖')
  })
  staged.activate()
  assert.equal(read(live, 'node_modules/version'), '新依赖')
  assert.equal(read(live, 'package.json'), '新清单')
  assert.equal(read(live, 'package-lock.json'), '旧锁')
  staged.commitLock()
  assert.deepEqual(plan(), { changed: [], services: [], ingress: false })
  staged.rollback()
  staged.cleanup()
  assert.equal(read(live, 'node_modules/version'), '旧依赖')
  assert.equal(read(live, 'package.json'), '旧清单')
  assert.equal(read(live, 'package-lock.json'), '旧锁')
} finally {
  fs.rmSync(depsFixture, { recursive: true, force: true })
}

const oldFrontend = 'index-before.js'
const frontend = 'index-after.js'
const redirect = '<script>/*yyds-inline*/localStorage.setItem("ad_redirect_last_at","1");window.location.href="https://fixture.invalid/";</script>'
const unchanged = '<title>菠萝视频</title><script>window.kept = true;</script>'
const root = unchanged + '<script type="module" src="/assets/' + oldFrontend + '"></script>' + redirect
const index = patchProductionIndex(root, oldFrontend, frontend)
assert.equal(index, unchanged + '<script type="module" src="/assets/' + frontend + '"></script>')
assert.equal(patchProductionIndex(index, frontend, frontend), index)
assert.throws(() => patchProductionIndex(root + redirect, oldFrontend, frontend))
assert.throws(() => patchProductionIndex(root, 'unknown.js', frontend))

const oldDownload = '<a href="../app.mobileconfig">苹果手机下载</a><a href="../app.apk">安卓手机下载</a><a id="web" href="../">打开网页版</a>' +
  '<script>const code=new URLSearchParams(location.search).get("inviteCode");if(code)document.getElementById("web").href="../?"+new URLSearchParams({inviteCode:code});</script>'
const download = patchIosDownload(oldDownload)
assert.match(download, /添加到主屏幕/)
assert.match(download, /href="\/#\/appcenter"/)
assert.match(download, /"ios-launch"\)\.href="\/#\/appcenter\?"/)
assert.match(download, /href="..\/app\.apk"/)
assert.doesNotMatch(download, /mobileconfig/)
assert.equal(patchIosDownload(download), download)
assert.throws(() => patchIosDownload(oldDownload.replace('苹果手机下载', '未知入口')))

const nginx = fs.readFileSync(new URL('./b12sl5x.cn.conf', import.meta.url), 'utf8')
const oldNginx = nginx.replace(/    location = \/h5\/app\.mobileconfig \{[^}]+\}\n\n/, '')
assert.notEqual(nginx, oldNginx)
assert.equal(patchLegacyIosProfileLocation(oldNginx), nginx)
assert.equal(patchLegacyIosProfileLocation(nginx), nginx)

const bundle = 'console.log("fixture")'
const receipt = {
  frontend, frontendSha256: hashBytes(bundle),
  publicEntries: [{ path: '/', sha256: hashBytes(index) }, { path: iosDownloadPath, sha256: hashBytes(download) }],
}
const fetcher = async (url, options) => {
  assert.equal(url.origin, productionOrigin)
  assert.equal(options.cache, 'no-store')
  if (url.pathname === legacyIosProfilePath) {
    assert.equal(options.redirect, 'manual')
    return new Response(null, { status: 302, headers: { location: iosDownloadPath + '#ios' } })
  }
  return new Response(new Map([['/', index], [iosDownloadPath, download], ['/assets/' + frontend, bundle]]).get(url.pathname))
}
await verifyPublicEntries(receipt, fetcher)
await assert.rejects(verifyPublicEntries(receipt, async (url, options) =>
  url.pathname === iosDownloadPath ? new Response(oldDownload) : fetcher(url, options)))
await assert.rejects(verifyPublicEntries(receipt, async (url, options) =>
  url.pathname === legacyIosProfilePath ? new Response('old profile') : fetcher(url, options)))
console.log('PASS 生产首页跳转移除、iPhone 安装迁移、安卓兼容和公网回执核验')
