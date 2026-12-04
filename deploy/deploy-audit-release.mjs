// Manifest-based deployment, called only by the project's restricted CI key.
// Operator data and customer databases are never copied from this checkout.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { hashBytes as sha, iosDownloadPath, patchIosDownload, patchLegacyIosProfileLocation, patchProductionIndex, verifyPublicEntries } from './production-entry.mjs'
import { adminLockSha256, stageAdminDependencies, verifyAdmin } from './admin-dependencies.mjs'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const adminDir = '/opt/ads-king/admin'
const read = file => fs.readFileSync(file, 'utf8')
function atomic(file, data, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.audit-new'
  const fd = fs.openSync(tmp, 'w', mode)
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, file)
}
export function patchIngress(code, shared = false, bundle = false) {
  if (shared) {
    const start = code.indexOf('location = /m3u8-proxy {')
    const end = code.indexOf('\n# Najin', start)
    assert.ok(start >= 0 && end > start, 'Known unused proxy block required')
    return code.slice(0, start) + 'location = /m3u8-proxy { return 403; }\n' + code.slice(end)
  }
  code = code.replaceAll('X-Forwarded-For $proxy_add_x_forwarded_for', 'X-Forwarded-For $remote_addr')
  // /dewu-api 遗留前缀：Express 仅对经该前缀到达的请求放行 ?key=，识别靠
  // X-Original-URI；转发层不透传时 query key 恒 401（2026-11-23 播放故障确认）。
  if (code.includes('location ^~ /dewu-api/') && !code.includes('X-Original-URI')) {
    const marker = 'rewrite ^/dewu-api/(.*)$ /boluo-api/$1 break;'
    assert.ok(code.includes(marker), 'dewu-api rewrite block required')
    code = code.replace(marker, marker + '\n        proxy_set_header X-Original-URI $request_uri;')
  }
  // P0：api-session.json 含上游 API token，公共 /data/ 一律不放行；
  // 已部署的 live conf 里的旧正则也要就地剥掉。
  code = code.replaceAll('api-session|', '').replaceAll('|api-session', '')
  if (bundle) code = code.replaceAll('(config|popups|tabs|meta)', '(config|popups|tabs|meta|site-bundle)')
  if (!code.includes('location ^~ /data/')) {
    const marker = '    location / {\n        proxy_pass http://127.0.0.1:8790;'
    assert.equal(code.split(marker).length, 2)
    code = code.replace(marker, '    location ^~ /data/ {\n        if ($uri !~ "^/data/(config|popups|tabs|meta' + (bundle ? '|site-bundle' : '') + ')\\.json$") { return 404; }\n        proxy_pass http://127.0.0.1:8790;\n        add_header Cache-Control "no-store" always;\n    }\n\n' + marker)
  }
  return code
}

export function planRuntimeChanges(operations, adminDependenciesChanged = false) {
  const changed = operations.filter(op => !op.before?.equals(Buffer.from(op.data)))
  const services = []
  if (changed.some(op => op.target === '/opt/ads-king/najin-pay-bff.mjs')) services.push('najin-pay')
  if (adminDependenciesChanged || changed.some(op => /^\/opt\/ads-king\/admin\/(server\.mjs|lib\/.+\.mjs)$/.test(op.target))) services.push('ads-king-admin')
  return { changed, services, ingress: changed.some(op => op.target.endsWith('.conf')) }
}

function stageForcedCommand() {
  const target = '/usr/local/sbin/joker-ads-ci-deploy'
  const mirror = read(path.join(root, 'deploy/joker-ads-ci-deploy.sh'))
  const start = mirror.indexOf('\n#!/usr/bin/env bash\n')
  assert.ok(start >= 0, '找不到 SSH 强制命令的脚本起点')
  const data = mirror.slice(start + 1)
  const before = read(target)
  if (before === data) return { sha256: sha(data) }

  // 只迁移线上旧的整项目 npm 安装入口，其他线上脚本差异交给运维核对。
  assert.match(before, /^[ \t]*npm ci --prefix "\$release" --ignore-scripts --no-audit --no-fund$/m)
  assert.ok(before.includes('flock -n 9 || exit 75') && before.includes('test "$revision" = "$head_sha"'))
  execFileSync('bash', ['-n'], { input: data })
  // 旧脚本已从锁文件安装这些包，利用缓存离线核对新依赖目录可用。
  execFileSync('npm', ['ci', '--prefix', path.join(root, 'deploy'), '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], { stdio: 'inherit' })
  return { target, data, before, mode: fs.statSync(target).mode & 0o777, sha256: sha(data) }
}

// 上游 apiSession token 是架构性客户端凭据：前端 apiFetch 直连上游 /api/v1，
// token 已随 JS bundle（baked api-session.json）与 APK 分发，site-bundle 是它的
// 运行时轮换通道。此处不得做脱敏变换，否则管理员轮换 token 后浏览器拿不到新值。
// 彻底改为服务端注入（/api-proxy/ 注入 token）属架构改造，另起 PR。

async function deploy(revision, out) {
  console.log('开始核对线上文件')
  assert.match(revision, /^[a-f0-9]{40}$/)
  const manifest = JSON.parse(read(path.join(out, 'manifest.json')))
  const sourceAdmin = path.join(root, 'admin')
  assert.match(manifest.adminLockSha256, /^[a-f0-9]{64}$/)
  assert.equal(adminLockSha256(sourceAdmin), manifest.adminLockSha256, '后台依赖锁文件与发布清单不一致')
  const adminDependenciesChanged = adminLockSha256(adminDir) !== manifest.adminLockSha256
  const baseline = JSON.parse(read(path.join(root, 'deploy/audit-baseline.json')))
  const web = '/www/wwwroot/b12sl5x.cn', receiptFile = web + '/deployment.json'
  const previous = JSON.parse(read(receiptFile))
  // 冻结产物（deploy/frontend-boluo.js override）允许源码变更与产物哈希并存：
  // 前端源码修复以源码契约为准重钉，部署产物保持线上已验证字节。
  if (!manifest.frozen && previous.sourceDigest && previous.sourceDigest !== manifest.sourceDigest) assert.notEqual(previous.frontendSha256, manifest.frontendSha256, 'Changed frontend source must produce a changed runtime artifact')
  const expected = { ...baseline, ...Object.fromEntries((previous.files || []).map(f => [f.target, f.sha256])) }
  const ingressPaths = ['/www/server/panel/vhost/nginx/b12sl5x.cn.conf', '/www/server/panel/vhost/nginx/admin.b12sl5x.cn.conf', '/www/server/panel/vhost/nginx/extension/seduoduo.cc/ads-king-proxy.conf']
  const operations = manifest.files.map(item => {
    assert.match(item.source, /^(admin\/(server\.mjs|lib\/[\w-]+\.mjs|public\/(admin\.(js|css)|(?:index|_style-source)\.html))|deploy\/najin-pay-bff\.mjs)$/)
    const target = item.source.startsWith('admin/') ? '/opt/ads-king/' + item.source : '/opt/ads-king/najin-pay-bff.mjs'
    assert.equal(item.target, target)
    const data = read(path.join(root, item.source)).replaceAll('\r\n', '\n')
    assert.equal(sha(data), item.sha256)
    return { ...item, data, sha256: item.sha256, sticky: target.endsWith('/najin-pay-bff.mjs') }
  })
  for (const [i, target] of ingressPaths.entries()) {
    const secured = patchIngress(read(target), i === 2, manifest.stage >= 2)
    const data = i === 0 ? patchLegacyIosProfileLocation(secured) : secured
    operations.push({ target, data, sticky: true, rollbackData: data === secured ? undefined : secured })
  }
  for (const item of operations) {
    item.before = fs.existsSync(item.target) ? fs.readFileSync(item.target) : null
    if (item.before) assert.equal(sha(item.before), expected[item.target], 'Unexpected runtime drift: ' + item.target)
    else assert.equal(expected[item.target], undefined, 'Expected runtime file missing: ' + item.target)
    item.sha256 = sha(item.data)
  }
  const { changed, services, ingress } = planRuntimeChanges(operations, adminDependenciesChanged)
  const runtimeChanges = { filesChanged: changed.length, adminDependenciesInstalled: adminDependenciesChanged,
    restarted: services, nginxReloaded: ingress }
  const indexFile = web + '/index.html', index = read(indexFile)
  const downloadFile = web + iosDownloadPath + 'index.html', download = read(downloadFile)
  const nextIndex = patchProductionIndex(index, previous.frontend, manifest.frontend)
  const nextDownload = patchIosDownload(download)
  const publicEntries = [{ path: '/', sha256: sha(nextIndex) }, { path: iosDownloadPath, sha256: sha(nextDownload) }]
  assert.equal(sha(fs.readFileSync(web + '/assets/' + previous.frontend)), previous.frontendSha256)
  const bundle = fs.readFileSync(path.join(out, manifest.frontend))
  assert.equal(sha(bundle), manifest.frontendSha256)
  const assetFile = web + '/assets/' + manifest.frontend
  const assetExists = fs.existsSync(assetFile)
  if (assetExists) assert.equal(sha(fs.readFileSync(assetFile)), manifest.frontendSha256)
  if (manifest.stage >= 3) execFileSync(process.execPath, [path.join(root, 'scripts/test-audit-runtime.mjs')], { stdio: 'inherit', env: { ...process.env, AUDIT_BUNDLE_OUT: out } })
  const forcedCommand = stageForcedCommand()
  if (previous.revision === revision && previous.status === 'verified' &&
      previous.frontendSha256 === manifest.frontendSha256 && previous.sourceDigest === manifest.sourceDigest &&
      previous.forcedCommandSha256 === forcedCommand.sha256 && !forcedCommand.target &&
      previous.adminLockSha256 === manifest.adminLockSha256 &&
      !adminDependenciesChanged && !changed.length && assetExists && nextIndex === index && nextDownload === download) {
    await verifyPublicEntries({ ...manifest, publicEntries })
    console.log('已核对当前生产回执，跳过重复发布')
    return
  }
  const backup = '/opt/ads-king/backups/audit-' + manifest.stage + '-' + revision + '-' + Date.now()
  fs.mkdirSync(backup, { recursive: true, mode: 0o700 })
  for (const [i, op] of operations.entries()) if (op.before) fs.writeFileSync(path.join(backup, i + '.before'), op.before, { mode: 0o600 })
  fs.writeFileSync(backup + '/index.before', index, { mode: 0o600 })
  fs.writeFileSync(backup + '/download-index.before', download, { mode: 0o600 })
  fs.writeFileSync(backup + '/receipt.before', read(receiptFile), { mode: 0o600 })
  const publishedFile = '/opt/ads-king/site-data/published.json'
  if (fs.existsSync(publishedFile)) fs.writeFileSync(backup + '/published.before.json', fs.readFileSync(publishedFile), { mode: 0o600 })
  fs.writeFileSync(backup + '/rollback.json', JSON.stringify({ revision, files: operations.map((o, i) => ({ target: o.target, before: o.before ? i + '.before' : null, sticky: o.sticky, beforeSha256: o.before ? sha(o.before) : null, afterSha256: o.sha256 })) }, null, 2), { mode: 0o600 })
  const applied = []
  let adminDependencies
  let ingressValidated = false
  let restarted = false
  let indexWritten = false
  let downloadWritten = false
  try {
    if (adminDependenciesChanged) {
      console.log('开始隔离安装并验收后台依赖')
      adminDependencies = stageAdminDependencies(sourceAdmin, adminDir, backup)
    }
    console.log('开始安装生产文件')
    for (const op of changed) {
      atomic(op.target, op.data)
      applied.push(op)
    }
    for (const op of changed.filter(o => o.target.endsWith('.mjs') || o.target.endsWith('/admin.js'))) execFileSync(process.execPath, ['--check', op.target])
    if (ingress) execFileSync('nginx', ['-t'], { stdio: 'inherit' })
    ingressValidated = true
    adminDependencies?.activate()
    if (services.length) {
      restarted = true
      execFileSync('systemctl', ['restart', ...services])
    }
    if (ingress) execFileSync('systemctl', ['reload', 'nginx'])
    console.log('已处理生产运行文件 ' + JSON.stringify(runtimeChanges))
    let healthy = false
    for (let i = 0; i < 40; i++) {
      try { healthy = (await fetch('http://127.0.0.1:8790/health')).ok && (await fetch('http://127.0.0.1:8787/pay-bff/health')).ok } catch {}
      if (healthy) break
      await new Promise(r => setTimeout(r, 200))
    }
    assert.ok(healthy, 'Both application services healthy')
    if (!adminDependenciesChanged && changed.some(op => op.target.startsWith(adminDir + '/'))) verifyAdmin(adminDir)
    const newOrder = await fetch('https://b12sl5x.cn/pay-bff/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(newOrder.status, 503)
    assert.equal((await newOrder.json()).code, 'PAYMENT_DISABLED')
    assert.equal((await fetch('https://b12sl5x.cn/m3u8-proxy')).status, 403)
    for (const host of ['b12sl5x.cn', 'admin.b12sl5x.cn']) {
      assert.equal((await fetch('https://' + host + '/data/config.json.bak')).status, 404)
      assert.equal((await fetch('https://' + host + '/data/config.json')).status, 200)
      // P0：上游 token 文件在两站公共面都必须 404
      assert.equal((await fetch('https://' + host + '/data/api-session.json')).status, 404)
      if (manifest.stage >= 2) {
        const published = await fetch('https://' + host + '/data/site-bundle.json')
        assert.equal(published.status, 200)
        const snapshot = await published.json()
        assert.ok(Array.isArray(snapshot.config.apps))
        assert.ok(Number.isSafeInteger(snapshot.meta.version))
        // apiSession 是前端直连上游的运行时轮换通道，必须完整透出
        assert.ok(snapshot.apiSession && typeof snapshot.apiSession === 'object', 'site-bundle must carry apiSession')
      }
    }
    // Retain backups recoverably outside any HTTP data root.
    const live = '/opt/ads-king/site-data/live'
    for (const name of fs.readdirSync(live).filter(n => /^[\w.-]+\.(bak|tmp)$/.test(n))) {
      const target = path.join(backup, 'private-data-backups', name)
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
      fs.renameSync(path.join(live, name), target)
    }
    if (!assetExists) atomic(assetFile, bundle)
    if (nextIndex !== index) {
      atomic(indexFile, nextIndex)
      indexWritten = true
    }
    if (nextDownload !== download) {
      atomic(downloadFile, nextDownload)
      downloadWritten = true
    }
    console.log('开始校验公网入口')
    await verifyPublicEntries({ ...manifest, publicEntries })
    for (const op of operations) assert.equal(sha(fs.readFileSync(op.target)), op.sha256, 'Runtime hash ' + op.target)
    if (forcedCommand.target) {
      fs.writeFileSync(backup + '/forced-command.before', forcedCommand.before, { mode: 0o600 })
      atomic(forcedCommand.target, forcedCommand.data, forcedCommand.mode)
      assert.equal(sha(read(forcedCommand.target)), forcedCommand.sha256)
    }
    adminDependencies?.commitLock()
    assert.equal(adminLockSha256(adminDir), manifest.adminLockSha256, '线上后台锁文件哈希')
    const receipt = { ...manifest, revision, deployedAt: new Date().toISOString(), status: 'verified', publicEntries,
      forcedCommandSha256: forcedCommand.sha256,
      runtimeChanges,
      files: operations.map(({ source, target, sha256 }) => ({ source, target, sha256 })) }
    fs.writeFileSync(backup + '/receipt.json', JSON.stringify(receipt, null, 2), { mode: 0o600 })
    console.log('开始写入生产回执')
    atomic(receiptFile, JSON.stringify(receipt, null, 2) + '\n')
    console.log('DEPLOYED ' + JSON.stringify({ revision, stage: manifest.stage, frontendSha256: manifest.frontendSha256, backup, files: receipt.files.length }))
  } catch (error) {
    adminDependencies?.rollback()
    for (const op of applied.reverse()) {
      if (op.sticky && ingressValidated) {
        if (op.rollbackData !== undefined) atomic(op.target, op.rollbackData)
        continue
      }
      if (op.before) atomic(op.target, op.before)
      else fs.unlinkSync(op.target)
    }
    if (indexWritten) atomic(indexFile, index)
    if (downloadWritten) atomic(downloadFile, download)
    if (restarted) execFileSync('systemctl', ['restart', ...services])
    if (ingress && ingressValidated) {
      execFileSync('nginx', ['-t'], { stdio: 'inherit' })
      execFileSync('systemctl', ['reload', 'nginx'])
    }
    console.error('ROLLED BACK application files; validated payment/proxy/data safety changes retained. Backup: ' + backup)
    throw error
  } finally {
    adminDependencies?.cleanup()
  }
}
if (process.argv[2] === '--deploy') await deploy(process.argv[3], path.resolve(process.argv[4]))
