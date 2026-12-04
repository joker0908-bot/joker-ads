import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

export const productionOrigin = 'https://b12sl5x.cn'
export const iosDownloadPath = '/h5/down/'
export const legacyIosProfilePath = '/h5/app.mobileconfig'
const oldIosDownload = '<a href="../app.mobileconfig">苹果手机下载</a>'
const iosWebApp = '<a id="ios-launch" href="/#/appcenter">用 Safari 打开菠萝视频</a>'
const iosInstructions = '<section id="ios" aria-label="iPhone 安装"><p>iPhone：用 Safari 打开菠萝视频，点「分享」→「添加到主屏幕」。如看到「打开为网页 App」，请开启后点「添加」。</p>' + iosWebApp + '</section>'
const redirectMarker = '/*yyds-inline*/'
const legacyProfileLocation = '    location = ' + legacyIosProfilePath + ' {\n        return 302 "' + iosDownloadPath + '#ios";\n    }\n\n'
export const hashBytes = data => createHash('sha256').update(data).digest('hex')

export function patchProductionIndex(html, previousFrontend, frontend) {
  const previous = '/assets/' + previousFrontend
  assert.equal(html.split(previous).length, 2, '找不到唯一的线上前端入口')
  assert.ok(html.split(redirectMarker).length <= 2, '首页包含多个旧跳转脚本')
  if (html.includes(redirectMarker)) {
    const script = html.match(/<script>\/\*yyds-inline\*\/[\s\S]*?<\/script>/)?.[0]
    assert.ok(script?.includes('ad_redirect_last_at') && script.includes('window.location.href'), '无法识别首页旧跳转脚本')
    html = html.replace(script, '')
  }
  return html.replace(previous, '/assets/' + frontend)
}

export function patchIosDownload(html) {
  if (html.includes(iosInstructions)) {
    assert.ok(!html.includes(oldIosDownload))
    return html
  }
  assert.equal(html.split(oldIosDownload).length, 2, '找不到唯一的旧 iPhone 下载入口')
  const inviteLink = 'if(code)document.getElementById("web").href="../?"+new URLSearchParams({inviteCode:code});'
  assert.equal(html.split(inviteLink).length, 2, '找不到下载页的邀请参数转发')
  return html.replace(oldIosDownload, iosInstructions).replace(inviteLink,
    inviteLink + 'if(code)document.getElementById("ios-launch").href="/#/appcenter?"+new URLSearchParams({inviteCode:code});')
}

export function patchLegacyIosProfileLocation(nginx) {
  if (nginx.includes(legacyProfileLocation)) return nginx
  const assets = '    location /assets/ {'
  assert.ok(!nginx.includes('location = ' + legacyIosProfilePath), '发现未知的旧 iPhone 安装路由')
  assert.equal(nginx.split(assets).length, 2, '找不到唯一的主站静态资源配置')
  return nginx.replace(assets, legacyProfileLocation + assets)
}

export async function verifyPublicEntries({ frontend, frontendSha256, publicEntries }, fetcher = fetch) {
  const routes = ['/', iosDownloadPath]
  assert.deepEqual(publicEntries?.map(item => item.path), routes, '回执缺少首页或下载页校验')
  const request = (path, redirect = 'error') => {
    const url = new URL(path, productionOrigin)
    url.searchParams.set('audit', String(Date.now()))
    return fetcher(url, { redirect, cache: 'no-store', signal: AbortSignal.timeout(8000) })
  }
  for (const { path, sha256 } of publicEntries) {
    const response = await request(path)
    assert.equal(response.status, 200, path)
    const bytes = Buffer.from(await response.arrayBuffer())
    const html = bytes.toString('utf8')
    assert.equal(hashBytes(bytes), sha256, path + ' 线上文件哈希')
    if (path === '/') {
      assert.ok(html.includes('/assets/' + frontend), '首页未加载发布包')
      assert.ok(!html.includes(redirectMarker), '首页仍有旧移动端跳转')
    } else {
      assert.ok(html.includes(iosInstructions) && !html.includes(oldIosDownload), 'iPhone 下载入口仍未更新')
      assert.ok(html.includes('href="../app.apk"'), '安卓下载入口缺失')
    }
  }
  const asset = await request('/assets/' + frontend)
  assert.equal(asset.status, 200)
  assert.equal(hashBytes(Buffer.from(await asset.arrayBuffer())), frontendSha256, '线上前端哈希')
  const legacy = await request(legacyIosProfilePath, 'manual')
  assert.equal(legacy.status, 302, '旧描述文件应跳到安装说明')
  assert.equal(new URL(legacy.headers.get('location'), productionOrigin).href, productionOrigin + iosDownloadPath + '#ios')
}
