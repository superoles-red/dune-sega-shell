import {browserFeatures,isInstalledWindow} from './browser-features.mjs?v=20261123-install-first';
import {installLanguage,localDiagnostics,mountInstallGate} from './install-gate.mjs?v=20261123-install-first';
import {loadProfile,mountPackageGate,packageReady} from './game-package.mjs';

const platform=browserFeatures();
const diagnostics=localDiagnostics(new URL(location.href));
const startup=window.duneStartup;

function preload(href,as){
 const link=document.createElement('link');link.rel='preload';link.href=href;link.as=as;
 if(as==='fetch'){link.crossOrigin='anonymous';link.type='application/wasm';}
 document.head.append(link);
}

async function launch(){
 const local=Object.values(diagnostics).some(Boolean);
 if(!local&&!isInstalledWindow()){
  let storage;try{storage=window.localStorage;}catch{}
  startup.finish();
  mountInstallGate({platform,gate:document.getElementById('install-gate'),language:installLanguage(navigator,storage)});
  // Chromium can use the worker to offer its native install prompt. The
  // installed iPhone app provisions its own cache on first launch.
  const worker=navigator.serviceWorker;
  const kind=platform.snapshot().installationKind;
  if(worker&&kind!=='apple'&&kind!=='mac-safari'&&navigator.onLine!==false){
   worker.register('./service-worker.js',{scope:'./',updateViaCache:'none'})
    .then(registration=>platform.observeRegistration(registration)).catch(()=>{});
  }
  return;
 }
 {
  const notify=({status,loaded,total})=>{
   if(status==='downloading')startup.progress({stage:'offline',loaded,total});
  };
  const unsubscribe=platform.subscribe(notify);
  try{await platform.ensureOffline();}finally{unsubscribe();}
 }
 // The original host still requests its normal resources. Wait for the
 // installed worker to own the page so none of those requests hits Pages.
 const profile=await loadProfile(), page=new URL(location.href);
 if(page.searchParams.get('package')==='replace'||!await packageReady(profile)){
  let storage;try{storage=window.localStorage;}catch{}
  startup.finish();
  page.searchParams.delete('package');
  mountPackageGate({profile,language:installLanguage(navigator,storage),onReady:()=>location.replace(page.href)});
  return;
 }
 if(!navigator.serviceWorker?.controller){location.reload();return;}
 if(diagnostics.legacy)startup.legacy();
 preload('./ui-assets/runtime-atlas.png?v=20261113-feedback','image');
 preload('./engine/dune_web.wasm?v=730bed669fe687f3','fetch');
 await import('./shell.js?v=20261123-install-first');
}

launch().catch(error=>{console.warn('Dune startup:',error);startup.fail();});
