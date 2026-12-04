# 唯一生产环境与发布记录

## 2026-12-05 自动部署依赖读取超时

### 后台运行依赖

- 每次发布比对候选 `admin/package-lock.json` 与线上同文件的 SHA-256。字节相同时，生产跳过后台依赖安装和依赖验收。后台代码如果也未变化，后台进程继续运行。
- 锁文件变化时，先在隔离目录以后台服务用户执行 `npm ci --omit=dev`，用临时数据验证后台安全、广告发布、配置写入和 SQLite。通过后才切换 `node_modules` 与 `package.json`，后台服务只重启一次。支付或 Nginx 仅在它们自己的运行文件变化时才有动作。
- 后台健康检查和公网验证通过后写入新锁文件，回执记录 `adminLockSha256` 和 `runtimeChanges.adminDependenciesInstalled`。失败时恢复已切换的后台文件和依赖，只有已尝试重启的服务才会在回滚时重启。旧依赖留在该次发布备份的 `admin-dependencies/` 中。

#### #42 线上验收

- 2026-12-05 03:34:25（新加坡时间），#42 合并触发的自动部署通过受限 SSH 与公网回执验证。生产修订为 `c57be0f9f212d68a5fa5bb6c1effb999c06150ec`。这次只发布 #42，#41 未重新发布。[生产部署任务](https://github.com/joker0908-bot/joker-ads/actions/runs/47409538746/job/145309028660)
- 候选和线上 `admin/package-lock.json` 内容相同，SHA-256 均为 `e52ed42d6fc8973462aaa9d6c6b0fcc52ffec5c705091995eb720c2548644363`。生产跳过后台依赖安装和隔离验收。回执记录 `filesChanged: 0`、`adminDependenciesInstalled: false`、`restarted: []`、`nginxReloaded: false`，即无运行文件改动、无服务重启、无 Nginx 重载。
- 主站首页、后台健康检查和支付健康检查均返回 HTTP 200。

### 编译依赖事故与验收

- #35 两次自动部署和 #36 的生产端 npm 日志记录了 `hls.js` 下载阶段的 `read ETIMEDOUT`。npm 退出值 `-110` 在 SSH 传回 Actions 时显示为 `146`。这些运行已完成 SSH 认证和源码解包。
- 发布构建使用 `deploy/package-lock.json` 锁定 Babel 解析器及其依赖。生产强制命令在该目录安装，优先复用 npm 缓存并对暂时性网络故障做有界重试。
- 发布按实际文件差异写入。后台服务端模块、支付脚本和 Nginx 配置分别只触发其对应服务的重启或重载。前端静态文件和部署链路改动可单独发布。
- 从旧强制命令过渡时，合并部署通过公网校验后会留存旧脚本并同步仓库镜像。回执记录脚本哈希与本次服务动作，同一修订已校验时可以通过自动链路核对回执。

### 线上验收

- 2026-12-05 02:04:02（新加坡时间），#38 合并触发的自动部署通过受限 SSH 和公网验证。生产回执为 `ea04a7765ecf62aca661ec2127fe6a20c3babf50`，强制命令 SHA-256 为 `a5a8f2fa46cd50c855754d7bd03f369f84817308835a069ab34c4d094a883b03`。回执记录运行文件改动为 0、服务重启列表为空、Nginx 未重载。[首次自动部署](https://github.com/joker0908-bot/joker-ads/actions/runs/47393461543/job/145252652204)
- 同一修订随后通过新强制命令复验。日志显示安装发布编译依赖后核对当前回执，并跳过重复发布。SSH 和公网验证均通过，`deployedAt` 仍为 02:04:02。#35 未重新发布。[复验任务](https://github.com/joker0908-bot/joker-ads/actions/runs/47393461543/job/145254171907) · [生产部署回执](https://b12sl5x.cn/deployment.json)

仅修改 `deploy/` 下的 `.md`、`.markdown` 文件或生产工作流规则时走常规 CI。生产自动部署由应用和部署运行文件的变更触发。需要单独验证生产工作流时，项目仍提供 `workflow_dispatch`。

## 生产入口、广告同步及发布回执修复

- 主站入口移除旧的移动端首访广告跳转。发布前校验已知入口，失败时恢复首页与下载页。
- 冻结前端使用发布快照和每 5 秒的版本检查。线上只读取 `site-bundle.json` 与 `meta.json`，旧独立会话 JSON 继续关闭。回归需要通过源码和实际冻结包的配置同步、弹窗用例。
- iPhone 入口使用 Safari 的「添加到主屏幕」。旧描述文件链接跳转到下载页的 iPhone 安装说明。已安装的旧图标要从新版入口重新添加。安卓下载继续指向现有 APK。
- 即使 SSH 未正常退出，工作流仍核对本次提交的回执、线上首页、下载页和前端文件。回执缺失或字节不符时发布检查失败。

## 2026-11-23 腾讯 VOD 边缘节点宕机事件与 dewu-api X-Original-URI 修复

- **事件**：腾讯 VOD 联通边缘 `116.162.172.54`（`tlgag.zzzjrcbank.com`、`4yyni.xiaomayipt.com` 经 `*.sched.vodtylego.tdnsvod1.cn` 唯一下发 IP）整机宕机且调度未摘除。上游每次 `/play` 动态分配 CDN，约 55-65% 播放落到这两个域名，`vseg` 回源 TCP 超时 → 502 → APP 视频不能放。与 11-17 部署无关（11-18 后零变更；huangguo 线、cloudfront、btkqgz 源同期健康）。
- **热修（服务器侧，非本提交内容）**：`/etc/hosts` 钉 `tlgag.zzzjrcbank.com`→`119.39.203.124`、`4yyni.xiaomayipt.com`→`58.251.62.53`（已实测腾讯 `sign=` 不绑 edge IP，多个活 edge 返回同内容）；备份 `/etc/hosts.bak-vodpin-*`。**上游调度修复后须删除这两行**。`BOLUO_FETCH_MS` 8000→30000（`/etc/ads-king/admin.env`，备份 `admin.env.bak-fetchms-*`），消除远端 edge 慢取数的残余超时。
- **本提交修复**：`/dewu-api/` 转发块补 `proxy_set_header X-Original-URI $request_uri;`——Express `dewuLegacyPath()` 靠它识别原前缀放行遗留 `?key=`；此前转发层不透传，`/dewu-api/...?key=` 恒 401（审计遗留缺陷，当前聚合方走 header、实际命中≈0）。`patchIngress` 幂等补同一行。
- **落地经过**：线上 conf 在 11-17 部署后被人工改动过（`/dewuu`、`/dewu.apk` 改 301 到 `boluo.apk`、删除 HGJ 首访劫持门、去掉一条注释），与回执 sha 漂移，CI 部署被 `Unexpected runtime drift` 拦住。处置：手工把同一行写入线上 conf（备份 `.bak-xori-*`）、`nginx -t`+reload、公网验证 `?key=` 200/`boluo-api` 仍 401，并把 deployment.json 中该 conf 的记录 sha 更新为当前实际值；本仓库 conf 已同步为线上实况。后续 CI 部署因 patch 幂等不再改动该文件。
- **遗留待办**：上报上游/juhe 推腾讯摘除坏节点；`PLAY_TTL_SEC`×聚合端 m3u8 缓存的 410 风险（11-20 曾爆发 3.4 万，双重编码 u= 客户端 bug 叠加）；`ufiwf.btkqgz.com` 间歇性抖动观察中。

## 2026-11-17 审计修复与 CI 强制命令入库

- **P0**：公共 `/data/` 不再放行 `api-session.json`（上游 API token 曾可被任何人直接下载）。`b12sl5x.cn.conf` 的 allowlist 正则已删 `api-session`；`deploy-audit-release.mjs` 的 `patchIngress` 会就地剥除线上 conf 中残留的 `api-session`（含 admin 子域注入块），部署后断言两站 `/data/api-session.json` 返回 404。**注意**：`/data/site-bundle.json` 中的 `apiSession`（含 token/uid）**刻意保留**——它是前端 `apiFetch` 直连上游 `/api/v1` 的运行时轮换通道，token 同样 baked 进 JS bundle 与 APK，属架构性客户端凭据而非秘钥；剥掉会导致管理员轮换 token 后浏览器拿不到新值。彻底改为服务端注入（`/api-proxy/` 注入 token、前端零凭据）属架构改造，另起 PR。
- **P1**：`/pay-bff/notify` 从「只记日志」改为真实入账：按 najin 签名方案验签（不匹配回 400 且记 `verified:false`），验签通过且 `status>=2` 时以 `x-pay-internal` 头调用 `ADMIN_INTERNAL_ORIGIN/api/internal/pay/credit`（默认 `http://127.0.0.1:8790`，超时 8 秒），失败回非 200 让上游重试，成功回 `success` 纯文本。`CREATE_ENABLED=false` 不变；`NAJIN_ALLOW_ORIGIN` 缺省收紧为 `https://b12sl5x.cn`；`NAJIN_CREATE_URL`/`NAJIN_QUERY_URL` 非 https 时启动告警（端点为对方所有，无法强制）。
- **CI 强制命令仓库副本**：`deploy/joker-ads-ci-deploy.sh` 是服务器 `/usr/local/sbin/joker-ads-ci-deploy` 的逐字节镜像（2026-11-17 经 `ssh -o BatchMode=yes allenwebads 'cat /usr/local/sbin/joker-ads-ci-deploy'` 拉取，1809 字节）。部署私钥在服务器侧只被允许执行这一条命令，该脚本此前只存在于服务器。**改动必须两侧同步**：先更新服务器版本并验证，再把同一版本回写仓库副本；推送仓库不会自动替换服务器已安装的副本。核对方法见文件头注释。`deploy/ci-deploy-command.sh` 是更早入库的历史蓝本，与线上已分叉，以 `joker-ads-ci-deploy.sh` 为准。

## 2026-10-07 后台保存即上线、前台自动同步

- 后台应用新增/编辑/删除、分类映射、弹窗、促销、悬浮条、精选广告和我的页快捷入口，保存成功即原子更新 `published.json` 并递增版本；不再要求另外发布。前后台都以已发布快照为准，修改只覆盖请求对应模块，不把其他旧草稿夹带上线。
- 兼容草稿在提交后镜像；镜像写入失败返回 `published: true` 和 `draftWarning`，审计失败仍使用 `auditWarning`。提交前失败不改变线上或草稿，不把“仅保存草稿”报告成成功。
- 保留 `/api/admin/publish` 给已打开的旧后台页兼容调用，但它只核对已上线版本，绝不导入旧草稿。新后台按钮为「核对线上版本」，保存提示包含实际版本。列表新增只在保存成功后进入列表，取消编辑不会被其他保存动作带上线。
- 前台首次读取完整快照；可见页面每 5 秒读取轻量版本，有变化才取完整快照；focus/online/visibility/pageshow 检查最新版本，隐藏/pagehide 暂停轮询，重复启动不创建重复定时器。请求使用既有超时机制且 single-flight。
- 同步不重置 `ready`、不整页重载、不重建客户身份/播放组件；失败保留已知配置和可操作的错误提示，恢复后重试。旧版本响应不会覆盖新版本。顶部广告图片/链接、替换的坏图、当前分类和仍在显示的弹窗同步响应变化；已关闭弹窗队列不因轮询重新弹出。
- 源码和 stage 6 精确前端补丁同步交付；继续使用 GitHub Actions、源码契约和部署回执，不用 Vite 全量构建覆盖现网。运行时广告数据、客户数据库、支付关闭状态和 APK 不随代码发布覆盖。
- 验证：`test-ad-sync.mjs` 的真实 API 无二次发布用例、`test-audit-config.mjs` 的原子故障及镜像失败用例、`test-audit-runtime.mjs` 的源码/实际产物同步生命周期用例。设置 `AD_SYNC_AUTO_BROWSER_BUNDLE` 和可选的 `PLAYWRIGHT_MODULE` 可运行真实隔离后台 + 实际前端/后台界面联动（约 5 秒自动显示、改名/链接/删除、焦点恢复、保持页面、广告图片/链接、分类和弹窗变化）。未在生产添加测试广告。
- 首次部署前已打开的旧前端需刷新/重新进入一次，加载新同步代码；之后后台内容变更无需用户再手动刷新。浏览器验收不等于 Android/iOS 真机验收。

## 2026-10-03 广告同步修复与自动发布

- 运行时 JSON 改由现有后台服务读取，公开站点只放行 config/popups/tabs/meta/api-session 五类文件；解决原子发布产生 root:root 0600 文件后 Nginx 返回 403、前台退回旧广告的问题。上传图片路径使用优先前缀，避免被通用图片 location 截获。
- 新增应用同步进入官方推荐及已有推荐/下载筛选；改名、删除维护分类引用。明确为空的弹窗数组不再回退旧广告；上传 image 优先于旧 coverUrl。
- 当前前端补丁产物 `index-server-ce82a760c7a1.js`，SHA-256 `ce82a760c7a123aa8e911ce8ac128304b4aa821de594adea894553308260932c`。仅从下文记录的 `46d1d07f01e5` 精确基线生成，不用历史源码构建覆盖当前生产。
- `.github/workflows/deploy-production.yml` 在相关文件推送 main 时运行：真实后台隔离回归 → 重现生产前端补丁 → SSH 发布 → 公开部署版本回读。`deployment.json` 的 revision 必须等于该次 GitHub 提交才算部署通过。
- `deploy/deploy-ad-sync.mjs` 只修改对应后台逻辑、一个辅助模块、Nginx 数据路由和前端入口/资源；不复制种子数据、不改客户数据库、不发布草稿、不覆盖 APK、H5 或落地页。重复执行验证已修复状态；未知前端版本停止。失败恢复本次修改前的文件。
- 部署专用 SSH 公钥使用 `restrict` 和固定命令 `/usr/local/sbin/joker-ads-ci-deploy`，只接受当前 main 的完整 SHA；无交互 shell、PTY、端口或代理转发。主机密钥固定校验。GitHub Secrets 为 `AD_SYNC_DEPLOY_KEY`、`AD_SYNC_KNOWN_HOSTS`，不复用工作站私钥。
- 固定命令的已安装版本源于 `deploy/ci-deploy-command.sh`，它只提取指定部署脚本、辅助模块和回归测试。修改这个入口文件需要在服务器单独更新，不由发布包自行覆盖。
- 每次部署备份与回执在 `/opt/ads-king/backups/ad-sync-<提交>-<时间>/`。首次热修复的后台/入口备份在 `/opt/ads-king/releases/ad-sync-20261003/backup/`，Nginx 原配置为 `/www/server/panel/vhost/nginx/b12sl5x.cn.conf.before-ad-sync-20261003T072156Z`。历史资源保留可恢复。
- 用户操作流程维持“保存草稿 → 发布 → 前台刷新”；未增加已经打开页面的实时轮询。线上只做读取核对，新增/改名/删除/清空/上传测试使用独立临时数据库和站点文件。

## 永久规则

用户于 2026-09-29 确认：**唯一永久生产环境只部署在自有服务器上，所有曾经的旧生产环境取消。以服务器运行版本为事实基准。**

- 唯一生产服务器：`AllenWebAds-001`（RAKsmart 服务 436567）。
- 主站：`https://b12sl5x.cn/`，服务器 IP `107.149.129.35`，目录 `/www/wwwroot/b12sl5x.cn`。
- 落地页：`http://okqpkdj.cn/`，同机 IP `107.149.129.200`，目录 `/www/wwwroot/okqpkdj.cn`。
- 广告后台和身份卡服务：`/opt/ads-king/admin`；运行时站点数据 `/opt/ads-king/site-data`。
- GitHub 只保存代码、部署工具和变更记录。GitHub Pages、Cloudflare Pages 不再是生产或备用生产的发布目标。
- 不用较旧的仓库源码构建覆盖服务器现有身份卡、邀请码、邀请统计功能。可以基于经过校验的现网产物做可追踪修改；不再把找到原发布电脑作为实施前置条件。
- 旧入口停用以实际下线、DNS 切换或只保留兼容跳转为准，不能仅凭修改文档宣称完成。

## 2026-09-29 现网基线

服务器直接校验与公开 HTTP 下载结果一致：

| 文件 | SHA-256 |
| --- | --- |
| `index.html` | `8c63997a93e532dbd1f81cb678701f9c99ceebc42321969d36ab0cc91faa2e3a` |
| `assets/index-BJq_-mQY.js` | `6641b7b64eab3b0a262554ef1c427170f09d316cc8615b564ec29cc4a4be9f40` |

这份服务器程序已经含有身份卡、二维码、复制和保存图片、`inviteCode`、邀请统计和 `/api/public/customers/claim`，身份在主站域名下使用原有本地存储及后台数据。仓库历史 `main` 的 Vue 源码不等同于此线上版本。

本次从现网产物生成差异，不迁移数据库，也不重新生成既有客户身份。`patch-production-nav.py` 只允许在上述精确基线上执行，修改后反向还原并与原始字节比较，确保没有顺带改写身份卡及邀请代码。

## 删除旧底栏入口

本次改动：

1. 清理内置默认菜单中的旧品牌入口。精确字节锚点仍指向归档基线，见 [BRAND-MIGRATION.md](BRAND-MIGRATION.md)，不能改成新品牌名。
2. 删除自动补入旧入口的逻辑，并过滤遗留 `invite`、`home` 项。
3. 保留「应用、精选、抖阴、我的」四项，沿用原样式等宽排列。
4. 默认首页改为 `/#/appcenter`。
5. 生成新资源文件名，先写资源，再原子替换入口 HTML。原资源保留，便于回滚。

本地隔离验证使用服务器真实 JavaScript/CSS，客户接口只使用测试数据，不向生产发送测试绑定。正常菜单、带 `invite/home` 的遗留菜单、配置请求 503 三种情况均显示四项；375px 宽屏下每项 93.75px。已检查「我的」栏目、身份卡打开和二维码显示。剪贴板及图片下载尚未取得成功回执，不计为已通过。

当前生成资源：`index-nav4-630157cd2de0.js`，SHA-256 `630157cd2de02c297976ec12606a635a41959246e00479c9005752a7da784c9e`。

### 发布及回滚

```bash
# 在唯一生产服务器执行，校验不匹配会停止，不覆盖其他版本。
python3 deploy/patch-production-nav.py deploy \
  --site-root /www/wwwroot/b12sl5x.cn \
  --backup-root /opt/ads-king/backups

# 使用该次发布输出的具体备份目录；已有后续发布时会拒绝回滚。
python3 deploy/patch-production-nav.py rollback \
  --site-root /www/wwwroot/b12sl5x.cn \
  --backup-root /opt/ads-king/backups/nav4-<UTC时间>
```

备份保存入口 HTML、完整 assets 目录和发布校验记录。脚本不删除原资源、不改客户数据，也不覆盖后台草稿或在线广告配置。

已于 2026-09-29 01:34:59（新加坡时间；UTC 2026-09-28 17:34:59）上线。服务器备份：`/opt/ads-king/backups/nav4-20260928T173459473329Z`。公开 HTTP 返回的新 JS 与上述哈希一致；生产浏览器显示四项，每项 115px（460px 内容区）。

## 入口迁移到同一服务器

`migrate-production-entry.py` 在上述四项底栏版本上继续修改，不使用历史 Vue 源码重建覆盖生产。

- 正式 H5 地址改为 `https://b12sl5x.cn/h5/`，目录 `/www/wwwroot/b12sl5x.cn/h5`。保留原开屏画面及约两秒时长，以 `location.replace` 进入主站应用中心，并传递 `inviteCode`。
- 落地页「官方入口」进入服务器 H5。传入的邀请码优先；无邀请码时保留原默认值 `1110333149523`。
- 身份卡、邀请分享及二维码共用的新链接为 `http://okqpkdj.cn/?inviteCode=...`。
- 旧 `/#/invite` 与 `/invite` 在初始化客户领取之前跳转到落地页；旧展示组件及独占 CSS、视频引用移除。备份中的原资源保留供回滚。
- 下载页为 `https://b12sl5x.cn/h5/down/`；APK 和 mobileconfig 从旧 H5 原样复制到服务器，二维码同步指向新下载页。没有修改或重新签名安装文件，也没有新增安装后归因。

安装文件内容校验：

`deploy/entry-source.zip` 保存这次从公开旧 H5 下载并校验过的两个安装文件、开屏图和 HTML，以及公开前端 JS/CSS/入口 HTML 基线。生产服务器访问旧 H5 下载接口得到 HTTP 403，因此通过仓库传输这份原样备份；脚本逐文件核对固定哈希，不依赖旧站持续可访问。压缩包不含客户数据或访问凭据。`python deploy/verify-bundled-production.py` 可在隔离目录重现本次正式前端，供 CI 检查。

| 文件 | SHA-256 |
| --- | --- |
| `app.apk` | `56dc416de014fdb2f06bdbe7db6a56f1444603343e8edcb24ff1e0c1d317589b` |
| `app.mobileconfig` | `802af6b2d1db4210f72cb01ea493aa15473c6516ead8cae2a80ecf8f7991fe24` |

注意：原签名 mobileconfig 内仍含历史 `https://app.sb28.me/index.html` WebClip 地址。本次仅搬迁下载文件，未改动签名内容；不能把网页入口迁移描述为安装包内全部历史地址也已清理。

检查记录：

- 精确反向还原补丁，与原始 JS 字节比较，确认共享身份卡和 claim/localStorage 实现未被重写；仅替换共用分享 URL。
- `node scripts/verify-production-entry.mjs`：旧链接不启动 claim、邀请码转义和完整传递、默认邀请码、直接 H5 无邀请码、两秒 replace、无旧展示/视频引用均通过。
- `python deploy/test-production-entry.py crawled/_production-entry`：两站入口同时精确回滚；基线不符时不覆盖。
- 最终生成 JS 的本地浏览器检查：正常/遗留/503 配置均四项；身份卡可打开、二维码和新链接可见，复制/保存操作显示成功提示。自动化未取得剪贴板内容和新 PNG 下载回执，不能据此宣称端到端复制/保存已完全验收。
- 使用锁定依赖执行 `npm ci --ignore-scripts`、`npm run build` 成功。此构建只检查仓库历史源码，**不是本次发布产物**；发布的是通过哈希校验的服务器基线补丁。构建有大于 500kB 的 chunk 提示。

发布前先备份主站入口、完整 assets、落地页入口和发布哈希记录；先放入 H5/下载/QR/新 JS/CSS，再切换落地页及主站入口。中途入口切换失败会恢复本次已切换的入口。回滚命令：

```bash
python3 migrate-production-entry.py rollback \
  --site-root /www/wwwroot/b12sl5x.cn \
  --landing-root /www/wwwroot/okqpkdj.cn \
  --backup-root /opt/ads-king/backups/entry-<该次UTC时间>
```

入口迁移已于 2026-09-29 01:50:32（新加坡时间）上线。服务器备份：`/opt/ads-king/backups/entry-20260928T175032509473Z`。执行脚本来自提交 `ce0d930df1c5b8818d861a136160919257cb2fd1`，SHA-256 `2b973b9e3fe458880c6be51100ed30da6b8e02f65e45ce2cc761531eff4dcd09`。

最终 JS：`index-server-46d1d07f01e5.js`（SHA-256 `46d1d07f01e5f8f1589a9deec4460e43f458f28f9f24b00f79bf5d892b831d08`）；CSS：`index-server-4e39b5ffbea0.css`。主站、落地页、H5、下载页、QR、两份安装文件、开屏图及 JS/CSS 共 10 个公开 HTTP 文件全部与本地发布清单哈希一致。浏览器已确认加载最终 JS、四项底栏等宽。

用户随后明确本次剩余范围为“修改 GitHub 仓库的生产部署，然后打包 APK”。域名由其他人管理，DNS / 外部 Pages 停用不再作为本次后续执行事项。下表保留真实状态，不能改写成外部服务已全部取消。新增 Android 工程与签名说明见 [android/README.md](../android/README.md)；新 APK 独立交付，不自动替换落地页原安装文件。

## 旧环境停用清单

| 项目 | 当前亲自核实结果 | 停用状态 |
| --- | --- | --- |
| GitHub Pages 自动发布 | 本分支删除 `pages.yml`；`publish-pages.mjs` 明确拒绝发布；公网旧 Pages 地址当前 301 到主站 | 发布入口已在本分支停用；合并后才作用于默认分支。外部 Pages 服务未确认取消 |
| 旧 `51-pc.com` 发布 | 本分支删除 `deploy.yml`；旧引导脚本退出并说明已废弃 | 仓库入口已停用；不操作其他项目目录 |
| Cloudflare Pages H5 `app.b12sl5x.cn` | DNS 指向 `b12sl5x.pages.dev`；当前提供的令牌对目标 Pages 返回 403 | 尚未停用 |
| 用户标记的 Cloudflare 账户 | 已进入 `Joker870908@gmail.com's Account`，并选择 Pages 筛选；页面显示 `No projects found` | 未找到可停用的目标项目，不能视为已停用 |
| 域名解析 | `b12sl5x.cn` 的权威 NS 为 `ns1.julydns.com` / `ns2.julydns.com`；主域指向服务器，`app` 子域 CNAME 指向旧 Pages | 需要实际域名后台将 `app` 切到服务器，再移除旧 Pages 域名绑定/项目 |

停用前须让服务器接管对应入口和下载资源，保留已有链接的访问能力。Cloudflare 目标项目及其域名管理权限尚未取得时，如实保留此项未完成状态。

## 2026-11 安全审计修复摘要

本轮审计按 P0→P3 逐条处置如下（实现细节以上方 2026-11-17 一节及代码为准）：

- **P0｜上游会话凭证公网可读**：`/data/api-session.json` 原在公共白名单内，任何人可直接下载上游 API token。处置：Express 与 nginx 两侧白名单同时移除该文件，一律 404。
- **P0→重定性｜公开快照夹带 token/uid**：`/data/site-bundle.json` 直出完整 `apiSession` 系**设计使然**而非疏漏——上游 API token 在本架构中是客户端凭据（baked 进 JS bundle 与 APK，经 site-bundle 运行时轮换），审计按此重定性为架构风险项：**保留现状以维持轮换能力，后续以 `/api-proxy/` 服务端注入 token 的改造将其移出客户端**。短期缓解：已关闭冗余的 `api-session.json` 独立路由。
- **P1｜URL 明文凭据**：`/api/public/` GET 端点不再接受 `?token=`，身份卡凭据只走 `X-Card-Token`/`Authorization: Bearer` 头或 `dw_card` HttpOnly cookie，POST body 的 `cardToken` 保留；`/boluo-api/` 不再接受 `?key=`，改走 `x-api-key`/`Authorization` 头，`/dewu-api/` 遗留前缀仍放行 query key。新建短剧密钥前缀改为 `bl_`，存量 `dw_` 密钥继续有效。
- **P1｜支付回调不验签不入账**：`/pay-bff/notify` 现按 najin 签名方案验签（不符回 400），验签通过且已支付时以 `x-pay-internal` 头转发 `ADMIN_INTERNAL_ORIGIN/api/internal/pay/credit` 完成入账；`NAJIN_ALLOW_ORIGIN` 缺省收紧为主域。
- **P1｜签名密钥缺失可伪造**：`VIDEO_URL_SECRET` 未配置时播放地址签名/验签 fail closed（签名 503、验签 410），仅 `ALLOW_DEV_UNSIGNED=1` 的本地/测试环境退回 dev 密钥，生产严禁开启。
- **P2｜公开端点无限流**：`/api/public/ad-click`（60 次/分/IP）与 `/api/internal/pay/reserve`（20 次/分/IP）加进程内固定窗口限流，超限 429。
- **P2｜上传与响应面**：上传文件按 magic bytes 复核真实图片类型，不合格即删并 400；`/uploads` 一律 `nosniff`；后台管理页内联事件与图片/链接地址 XSS 加固；操作日志 CSV 导出做公式注入中和。
- **P3｜资源卫生与稳定性**：过期会话与孤儿 `customer_tokens` 启动时加每小时惰性清扫；boluo 目录落盘改为临时文件 + fsync + rename 原子写；上游非流式响应体设 64MB（媒体 256MB）上限；进程内缓存与限流 Map 设上界并淘汰最老条目；上游握手改单飞（single-flight）防并发互踩；`last_seen_at` 60 秒写节流。

### 遗留项（本轮不改，如实记录）

1. iOS `app.mobileconfig` 的 CMS 签名数据内仍残留「得污」字样：改动会破坏既有签名，且手头没有原签名材料，保持原样。
2. `/dewu-api/` 转发保留给 juhe 聚合后端：nginx 将其 rewrite 到 `/boluo-api/` 转发，`?key=` 仅对经 `/dewu-api` 前缀到达的请求放行；`/boluo-api/` 直连只认请求头。
3. `dw_admin`/`dw_card` cookie 名、`dw_card_token` localStorage 键与 `DW` 客户 ID 前缀因存量设备和邀请码兼容锁定保留；`dw_` 前缀存量密钥同样继续有效。
4. `deploy/joker-ads-ci-deploy.sh` 是服务器 `/usr/local/sbin/joker-ads-ci-deploy` 的仓库镜像，改动必须先更新服务器并验证、再把同一版本回写仓库，两侧不得分叉（核对方法见文件头注释）。
5. **上线后必须用 `/api/admin/api-session` 轮换上游 token**：曾随公开 JSON 可下载的凭证按已泄漏作废处理，轮换完成前本项不算收口。
