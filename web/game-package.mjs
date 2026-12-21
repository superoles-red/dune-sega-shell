import {openShareBuild} from './share-build.mjs';
import {cachedZipEntry,writeGameZip} from './game-zip.mjs';

const scope = new URL('./', import.meta.url);
const urlFor = name => new URL(name, scope).href;
const packageCache = profile => 'dune-local-game:' + scope.pathname + ':' + profile.id;
const readyMarker = urlFor('__dune_game_ready__');
const packageMeta = 'dune-package-meta:' + scope.pathname;
const selectedMarker = urlFor('__dune_game_selected__');
let installedRequest;
const decoder = new TextDecoder('utf-8', {fatal:true});

const mimeTypes = {
 bin:'application/octet-stream', js:'text/javascript', json:'application/json',
 png:'image/png', svg:'image/svg+xml', wasm:'application/wasm', webp:'image/webp', woff2:'font/woff2',
};

export async function loadProfiles(){
 const registry=await fetch(urlFor('package-versions.json')).then(response=>response.json());
 return Promise.all(Object.entries(registry).map(async ([release,{path,id}])=>{
  const profile=await fetch(urlFor(path)).then(response=>response.json());
  if(profile.version!==1||profile.id!==id||!/^[0-9a-f]{64}$/.test(id)||!profile.files?.['engine/dune_web.wasm'])throw Error('Invalid package manifest');
  return {...profile,release};
 }));
}

// The old shell had no selection marker. Its ready v1 cache can be used as-is.
export function installedProfile(profiles){
 return installedRequest??=(async()=>{
  const id=await (await caches.match(selectedMarker,{cacheName:packageMeta}))?.text();
  const selected=profiles.find(profile=>profile.id===id);
  if(selected&&await packageReady(selected))return selected;
  for(const profile of profiles)if(await packageReady(profile))return profile;
  return null;
 })();
}

export async function exportGameZip(options){
 const profile=await installedProfile(await loadProfiles());
 if(!profile)return null;
 const cache=await caches.open(packageCache(profile));
 const files=Object.entries(profile.files).map(([path,{bytes}])=>cachedZipEntry(cache,urlFor(path),path,bytes));
 return writeGameZip('Dune Sega - '+profile.release+'.zip',files,options);
}

export async function packageReady(profile){
 if(!await caches.has(packageCache(profile)))return false;
 const cache=await caches.open(packageCache(profile));
 const names=Object.keys(profile.files);
 const present=new Set((await cache.keys()).map(key=>key.url));
 if(names.some(name=>!present.has(urlFor(name))))return false;
 const marker=await cache.match(readyMarker);
 if(marker&&await marker.text()===profile.id)return !!await cache.match(urlFor('engine/dune_web.wasm'));
 // Recover an orphaned package only after checking every personal file.
 for(let i=0;i<names.length;i+=6){
  const valid=await Promise.all(names.slice(i,i+6).map(async name=>{
   const file=await cache.match(urlFor(name));
   return file?.ok&&matchesFile(await file.arrayBuffer(),profile.files[name]);
  }));
  if(!valid.every(Boolean))return false;
 }
 await cache.put(readyMarker,new Response(profile.id));
 return true;
}

async function matchesFile(data,spec){
 if(data.byteLength!==spec.bytes)return false;
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
 return Array.from(hash,byte=>byte.toString(16).padStart(2,'0')).join('')===spec.sha256;
}

class InvalidPackage extends Error {}
function requireZip(value){
 if(!value)throw new InvalidPackage('Invalid Dune package');
}

// The personal archive uses ordinary stored ZIP records. Verify its entire
// directory before allowing any paths from it to reach the browser cache.
function readZip(buffer, files){
 const view=new DataView(buffer), bytes=new Uint8Array(buffer);
 const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
 const count=Object.keys(files).length;
 const end=bytes.length-22;
 requireZip(end>=0&&u32(end)===0x06054b50&&u16(end+4)===0&&u16(end+6)===0&&u16(end+20)===0);
 requireZip(u16(end+8)===count&&u16(end+10)===count);
 const directory=u32(end+16);
 requireZip(directory+u32(end+12)===end);
 const contents=new Map();
 let position=directory;
 for(let i=0;i<count;i++){
  requireZip(position+46<=end&&u32(position)===0x02014b50);
  const flags=u16(position+8), length=u16(position+28), size=u32(position+24), local=u32(position+42);
  requireZip((flags&~0x0800)===0&&u16(position+10)===0&&u32(position+20)===size&&u16(position+34)===0);
  const filename=position+46;
  position=filename+length+u16(position+30)+u16(position+32);
  requireZip(position<=end);
  const name=decoder.decode(bytes.subarray(filename,filename+length));
  requireZip(Object.hasOwn(files,name)&&!contents.has(name)&&files[name].bytes===size);
  requireZip(local+30<=directory&&u32(local)===0x04034b50&&u16(local+6)===flags&&u16(local+8)===0&&u16(local+26)===length);
  const start=local+30+length+u16(local+28);
  requireZip(start+size<=directory&&decoder.decode(bytes.subarray(local+30,local+30+length))===name);
  contents.set(name,bytes.subarray(start,start+size));
 }
 requireZip(position===end);
 return contents;
}

export async function importPackage(file,profiles,onProgress=()=>{}){
 requireZip(file.size>=22&&file.size<=32*1024*1024);
 const buffer=await file.arrayBuffer();
 let selected;
 for(const profile of profiles){
  let entries;
  try{entries=[...readZip(buffer,profile.files)];}catch{continue;}
  let valid=true;
  for(const [name,data] of entries){
   if(!await matchesFile(data,profile.files[name])){valid=false;break;}
  }
  if(valid){selected={profile,entries};break;}
 }
 requireZip(selected);
 const {profile,entries}=selected;
 const cache=await caches.open(packageCache(profile));
 for(let i=0;i<entries.length;i+=8){
  await Promise.all(entries.slice(i,i+8).map(([name,data])=>{
   const type=mimeTypes[name.split('.').pop()]||'application/octet-stream';
   return cache.put(urlFor(name),new Response(data,{headers:{'Content-Type':type}}));
  }));
  onProgress(Math.min(entries.length,i+8),entries.length);
 }
 // The marker is written only after all validated files are present. Imports
 // for this manifest always write the same bytes, including across tabs.
 await cache.put(readyMarker,new Response(profile.id));
 await (await caches.open(packageMeta)).put(selectedMarker,new Response(profile.id));
}

export function shareGameBuild(language){
 openShareBuild({
  game:'Dune Sega',url:'https://superoles-red.github.io/dune-sega-shell/',
  language,exportZip:exportGameZip,
 });
}

export function mountPackageGate({profiles,language,onReady}){
 const gate=document.getElementById('package-gate'), title=gate.querySelector('h1');
 const picker=gate.querySelector('input'), button=gate.querySelector('button'), status=gate.querySelector('p');
 const ru=language==='ru';
 gate.lang=language;
 title.textContent=ru?'Добавить «Дюну»':'Add Dune';
 button.textContent=ru?'Выбрать ZIP':'Choose ZIP';
 status.textContent=ru?'Выберите «Dune Sega.zip» в «Файлах». Это нужно сделать один раз.':'Select Dune Sega.zip in Files. You only need to do this once.';
 const share=document.getElementById('share-uninstalled');
 share.textContent=ru?'Поделиться сборкой':'Share build';
 share.onclick=()=>shareGameBuild(language);
 gate.hidden=false;
 button.onclick=()=>picker.click();
 picker.onchange=async()=>{
  const file=picker.files?.[0];picker.value='';
  if(!file)return;
  button.disabled=true;
  status.textContent=ru?'Проверяем пакет…':'Checking the package…';
  try{
   await importPackage(file,profiles,(loaded,total)=>{status.textContent=(ru?'Сохраняем игру ':'Storing the game ')+loaded+'/'+total;});
   onReady();
  }catch(error){
   console.warn('Dune package:',error);
   if(error instanceof InvalidPackage){
    status.textContent=ru?'Не удалось открыть пакет. Выберите полный совместимый ZIP игры Dune Sega.':
     'Could not open the package. Select a complete, compatible Dune Sega ZIP.';
   }else{
    status.textContent=ru?'Не удалось сохранить игру. Проверьте доступ к файлу и свободное место.':
     'Could not save the game. Check file access and available storage.';
   }
   button.disabled=false;
  }
 };
}
