import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  hashBytes, iosDownloadPath, legacyIosProfilePath, patchIosDownload, patchLegacyIosProfileLocation,
  patchProductionIndex, productionOrigin, verifyPublicEntries,
} from './production-entry.mjs'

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
