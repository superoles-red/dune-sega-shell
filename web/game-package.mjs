const scope = new URL('./', import.meta.url);
const urlFor = name => new URL(name, scope).href;
const packageCache = profile => 'dune-local-game:' + scope.pathname + ':' + profile.id;
const readyMarker = urlFor('__dune_game_ready__');
const decoder = new TextDecoder('utf-8', {fatal:true});

const mimeTypes = {
 bin:'application/octet-stream', js:'text/javascript', json:'application/json',
 png:'image/png', svg:'image/svg+xml', wasm:'application/wasm', webp:'image/webp', woff2:'font/woff2',
};

export async function loadProfile(){
 const response=await fetch(urlFor('package-profile.json'));
 if(!response.ok)throw Error('Package manifest HTTP '+response.status);
 const profile=await response.json();
 if(profile.version!==1||!/^[0-9a-f]{64}$/.test(profile.id)||!profile.files?.['engine/dune_web.wasm'])throw Error('Invalid package manifest');
 return profile;
}

export async function packageReady(profile){
 if(!await caches.has(packageCache(profile)))return false;
 const cache=await caches.open(packageCache(profile));
 const marker=await cache.match(readyMarker);
 return !!marker&&await marker.text()===profile.id&&!!await cache.match(urlFor('engine/dune_web.wasm'));
}

function requireZip(value){
 if(!value)throw Error('Invalid Dune package');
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

export async function importPackage(file,profile,onProgress=()=>{}){
 requireZip(file.size>=22&&file.size<=32*1024*1024);
 const entries=[...readZip(await file.arrayBuffer(),profile.files)];
 for(const [name,data] of entries){
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  requireZip(Array.from(hash,byte=>byte.toString(16).padStart(2,'0')).join('')===profile.files[name].sha256);
 }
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
}

export function mountPackageGate({profile,language,onReady}){
 const gate=document.getElementById('package-gate'), title=gate.querySelector('h1');
 const picker=gate.querySelector('input'), button=gate.querySelector('button'), status=gate.querySelector('p');
 const ru=language==='ru';
 title.textContent=ru?'Добавить «Дюну»':'Add Dune';
 button.textContent=ru?'Выбрать ZIP':'Choose ZIP';
 status.textContent=ru?'Выбери Dune Sega.zip из iCloud Drive или «Файлов».':'Choose Dune Sega.zip from iCloud Drive or Files.';
 gate.hidden=false;
 button.onclick=()=>picker.click();
 picker.onchange=async()=>{
  const file=picker.files?.[0];picker.value='';
  if(!file)return;
  button.disabled=true;
  status.textContent=ru?'Проверяем пакет…':'Checking the package…';
  try{
   await importPackage(file,profile,(loaded,total)=>{status.textContent=(ru?'Сохраняем игру ':'Storing the game ')+loaded+'/'+total;});
   onReady();
  }catch(error){
   console.warn('Dune package:',error);
   status.textContent=ru?'Не удалось открыть пакет. Выбери исходный Dune Sega.zip и проверь свободное место.':
    'Could not open the package. Choose the original Dune Sega.zip and check available storage.';
   button.disabled=false;
  }
 };
}
