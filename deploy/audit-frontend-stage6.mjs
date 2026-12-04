import { sourceFunction } from './audit-frontend-stage2.mjs'
import { componentFunction } from './audit-frontend-stage3.mjs'
import { replaceFunction } from './audit-frontend-stage4.mjs'

function patchSiteConfigSync(code, bindings) {
  // Bootstrap occurs before appended code: declarations must not reset an
  // already-started load/timer, and helpers must be hoisted functions.
  code += '\nvar auditSiteFlight,auditSiteLoaded,auditSiteCleanup;'
  const names = {
    emptySiteConfig: 'auditEmpty', fetchJsonTimed: 'auditJSON',
    siteConfigFlight: 'auditSiteFlight', siteConfigLoaded: 'auditSiteLoaded',
    siteSyncCleanup: 'auditSiteCleanup', applySiteConfig: 'auditApplySite', startSiteConfigSync: 'auditSiteStart',
    ...bindings,
  }
  code = replaceFunction(code, names.loadSiteConfig, sourceFunction('src/composables/useSiteConfig.js', 'loadSiteConfig', names))
  for (const name of ['applySiteConfig', 'startSiteConfigSync']) code += '\n' + sourceFunction('src/composables/useSiteConfig.js', name, names)
  return code
}

export function patchFrozenSiteConfig(code, { exact }) {
  code += '\n' + sourceFunction('src/composables/useSiteConfig.js', 'emptySiteConfig', { emptySiteConfig: 'auditEmpty' })
  code += '\n' + sourceFunction('src/api/timedFetch.js', 'withRequestDeadline', { withRequestDeadline: 'auditDeadline' })
  code += '\n' + sourceFunction('src/api/timedFetch.js', 'fetchJsonTimed', { fetchJsonTimed: 'auditJSON', withRequestDeadline: 'auditDeadline' })
  code += '\nvar claimInFlight,refreshInFlight,auditCardShown;'
  const customer = {
    customerState: 'we', applyCustomerResult: 'auditApplyCustomer', claimCustomer: 'ts', refreshCustomer: 'u0',
    deviceFp: 'Qf', inviteCodeFromLocation: 'Ef', TOKEN_KEY: 'xp', fetchJsonTimed: 'auditJSON', readonly: 'e0',
    shouldAutoShowCard: 'as', markCardShown: 'ns', cardShown: 'auditCardShown',
  }
  const customerFile = 'src/composables/useCustomer.js'
  code += '\n' + sourceFunction(customerFile, 'applyCustomerResult', customer)
  code = replaceFunction(code, 'ts', sourceFunction(customerFile, 'claimCustomer', customer).replace('Qf: Qf()', 'deviceFp: Qf()'))
  code = replaceFunction(code, 'u0', sourceFunction(customerFile, 'refreshCustomer', customer))
  code = replaceFunction(code, 'as', sourceFunction(customerFile, 'shouldAutoShowCard', customer))
  code = replaceFunction(code, 'ns', sourceFunction(customerFile, 'markCardShown', customer))
  code = exact(code, 'fetch(`/api/public/pay/orders?token=${encodeURIComponent(O)}`,{credentials:"include",headers:{Accept:"application/json"}})',
    'fetch("/api/public/pay/orders",{credentials:"include",headers:{Accept:"application/json","X-Card-Token":O}})')
  code = patchSiteConfigSync(code, { siteConfig: 'l0', applyApiSession: '_y', readonly: 'e0', loadSiteConfig: 'By' })
  code = exact(code, 'const l0=m0({ready:!1,config:{...sy},popups:{...Mo},tabs:{...ze},version:1})', 'const l0=m0({ready:!1,error:"",...auditEmpty(),version:0})')
  code = exact(code, 'Q1(B4).use(v7).mount("#app")}g7();', 'Q1(B4).use(v7).mount("#app");auditSiteStart()}g7();')
  code = exact(code, 'V("div",_4,[De(r,', 'V("div",_4,[re(t).error?_("section",{role:"status",style:{padding:"12px",background:"#493712",color:"white"}},[P(re(t).error),_("button",{onClick:()=>By(),style:{marginLeft:"12px",padding:"4px 12px"}},"重试")]):me("",!0),De(r,')
  code = exact(code, 'const t=e,a=R0(t),n=t.image||"";function i(p){if(!a)', 'const t=e,a=Te(()=>R0(t)),n=Te(()=>t.image||"");function i(p){if(!a.value)')
  code = exact(code, 'De(Q4,Cd(up(n.value.promo||{})),null,16)', '(n.value.promo?.url||n.value.promo?.image||n.value.promo?.cover||n.value.promo?.text)?De(Q4,Cd(up(n.value.promo)),null,16):me("",!0)')
  code = exact(code, 'De(d3,Cd(up(n.value.floatBanner||{})),null,16)', 'n.value.floatBanner?.url?De(d3,Cd(up(n.value.floatBanner)),null,16):me("",!0)')
  code = exact(code, 'r.icon&&!a[l]', 'r.icon&&!a[r.icon]')
  code = exact(code, 'onError:m=>a[l]=!0', 'onError:m=>a[r.icon]=!0')
  const header = { props: 'e', activeCategory: 'n', activeMode: 'i', selectCategory: 'd', selectMode: 'o', syncHeaderSelection: 'auditSyncHeaderSelection' }
  code = exact(code, 'const a=rt(),n=ae("官方推荐"),i=ae("recommend"),p=t;', 'const a=rt(),n=ae("官方推荐"),i=ae("recommend"),p=t;' + sourceFunction('src/components/HeroHeader.vue', 'syncHeaderSelection', header) + ';dt(()=>[e.categories,e.modes],auditSyncHeaderSelection,{immediate:true});')
  code = exact(code, 'const b=Te(()=>l.map(s)),h=Te(()=>m.map(s)),w=Te(()=>y.map(s)),', 'const b=Te(()=>(t.tabs.mine?.quickApps||[]).slice(0,6)),h=Te(()=>(t.tabs.mine?.quickApps||[]).slice(6)),w=Te(()=>[...new Set(a.value.categoryApps?.byCategory?.["官方推荐"]||[])].map(name=>(a.value.apps||[]).find(app=>app.name===name)).filter(Boolean).slice(0,5)),')
  const oldMineSlots = code.match(/o=we,r=ae\(!1\),l=\[[^\]]+\],m=\[[^\]]+\],y=\[[^\]]+\];function s\(T\)/)?.[0]
  if (!oldMineSlots) throw new Error('找不到冻结包内写死的我的页广告位')
  code = exact(code, oldMineSlots, 'o=we,r=ae(!1);function s(T)')
  code = componentFunction(code, 'MinePage', 's', '')
  const popup = {
    showAt: 'h', markDone: 'w', close: 'x', onAdClick: 'u', onImageError: 'auditPopupImageError',
    refreshPopupConfig: 'auditRefreshPopupConfig', currentAd: 'auditCurrentAd', nextTimer: 'auditNextTimer',
    sessionQueueDone: 't', sessionIndex: 'a', showGen: 'n', index: 'r', queueLen: 'b', afterAds: 'd',
    gridAds: 'o', mode: 'l', visible: 'm', currentSrc: 'y', currentHref: 's', DONE_KEY: 'wc',
    decryptMedia: 'ai', resolveAdTarget: 'R0', trackAdInteraction: 'auditPopupTrack',
  }
  for (const name of ['showAt', 'markDone', 'close', 'onAdClick']) {
    code = componentFunction(code, 'AdPopup', popup[name], sourceFunction('src/components/AdPopup.vue', name, popup))
  }
  const popupHelpers = ['onImageError', 'refreshPopupConfig'].map(name => sourceFunction('src/components/AdPopup.vue', name, popup)).join('\n')
  code = exact(code, 'let t=!1,a=0,n=0;const i=e,p=W0()', 'let t=!1,a=0,n=0,auditNextTimer;const auditCurrentAd=ae(null);function auditPopupTrack(ad){Ln(ad.signUrl)}' + popupHelpers + '\nconst i=e,p=W0()')
  code = exact(code, 'return tt(()=>{try{if(sessionStorage.getItem(wc)==="1"||t)return}catch{if(t)return}h(a)})',
    'return dt(()=>[d.value,o.value],auditRefreshPopupConfig),T0(()=>{++n;clearTimeout(auditNextTimer)}),tt(()=>{try{if(sessionStorage.getItem(wc)==="1"||t){t=!0;return}}catch{if(t)return}h(a)})')
  code = exact(code, 'src:y.value,alt:"",class:"popup-img"', 'src:y.value,alt:"",class:"popup-img",onError:auditPopupImageError')
  return code
}

export function patchStageSix(code, { exact }) {
  code = patchSiteConfigSync(code, { siteConfig: 'rt', applyApiSession: 'sy', readonly: 'Zt', loadSiteConfig: 'yy' })
  code = exact(code, 'void yy();void Yo()', 'void yy();auditSiteStart();void Yo()')
  code = exact(code, 'const t=e,a=It(t),n=t.image||"";', 'const t=e,a=he(()=>It(t)),n=he(()=>t.image||"");')
  code = exact(code, 'function i(p){if(!a){p.preventDefault();return}auditTrack(t,"promo")}', 'function i(p){if(!a.value){p.preventDefault();return}auditTrack(t,"promo")}')
  code = exact(code, 'r.icon&&!a[l]', 'r.icon&&!a[r.icon]')
  code = exact(code, 'onError:f=>a[l]=!0', 'onError:f=>a[r.icon]=!0')
  const header = { props: 'e', activeCategory: 'n', activeMode: 'i', selectCategory: 'd', selectMode: 'o', syncHeaderSelection: 'auditSyncHeaderSelection' }
  code = exact(code, 'const a=l0(),n=pe("官方推荐"),i=pe("recommend"),p=t;', 'const a=l0(),n=pe("官方推荐"),i=pe("recommend"),p=t;' + sourceFunction('src/components/HeroHeader.vue', 'syncHeaderSelection', header) + ';y0(()=>[e.categories,e.modes],auditSyncHeaderSelection,{immediate:true});')
  const popup = { sessionQueueDone: 't', showAt: 'm', index: 'r', queueLen: 'h', refreshPopupConfig: 'auditRefreshPopupConfig' }
  code = exact(code, 'const auditCurrentAd=pe(null);', 'const auditCurrentAd=pe(null);' + sourceFunction('src/components/AdPopup.vue', 'refreshPopupConfig', popup))
  code = exact(code, 'return En(()=>{++n;clearTimeout(auditNextTimer)}),c0', 'return y0(()=>[d.value,o.value],auditRefreshPopupConfig),En(()=>{++n;clearTimeout(auditNextTimer)}),c0')
  return code
}
