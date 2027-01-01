import {tsDurationMs} from './mpegts-duration.mjs';
import {deepflixHost,deepflixSecret} from './deepflix-media.mjs';
import {lataddHost,sealLatadd,createLataddRelay} from './latadd-media.mjs';
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {publicRequest,readLimited,remoteURL,torboxMediaURL} from './addon-network.mjs';
import {transportAudioTracks} from './mpegts-audio.mjs';

const classicIds=new Set(JSON.parse(await readFile(new URL('./lacartoons-ids.json',import.meta.url),'utf8')).ids);
export const addonProviders={latinobrid:{name:'Latinobrid · TorBox',homepage:'https://latinobrid.stremx.net/configure'},lacartoons:{name:'LACartoons · Clásicos',manifest:'https://stremio-lacartoons-h7ha.onrender.com/manifest.json',seriesOnly:true},deepflix:{name:'DeepFlix',manifest:'https://mg.homelabx.qzz.io/manifest.json'},latam:{name:'Addon Latam',homepage:'https://addonlatampagina.duckdns.org/'},latadd:{name:'LAT-ADD',homepage:'https://stremio-addons.net/addons/lat-add'},hydra:{name:'Hydra · TorBox'},cinehack:{name:'CineHack TorBox',homepage:'https://stremio-addons.net/addons/cinehack-torbox'}};
const privateFile=new URL('./work/addons-local/config.json',import.meta.url);
const clean=(s,max=600)=>typeof s==='string'?s.replace(/https?:\/\/\S+/gi,'[enlace privado]').replace(/[\u0000-\u001f]/g,' ').slice(0,max):'';
export function addonIdentity(p){const kind=p.get('kind'),id=p.get('id');if(!['movie','series'].includes(kind)||!/^tt\d{5,12}$/.test(id||''))throw Error('Se necesita una correspondencia IMDb para esta fuente.');if(kind==='movie')return {kind,id};const season=Number(p.get('season')),episode=Number(p.get('episode'));if(!p.has('season')||!p.has('episode')||!Number.isInteger(season)||season<0||season>1000||!Number.isInteger(episode)||episode<1||episode>10000)throw Error('Selecciona un episodio válido.');return {kind,id,season,episode};}
export function streamPath(identity){return `/stream/${identity.kind}/${identity.id}${identity.kind==='series'?':'+identity.season+':'+identity.episode:''}.json`;}
export function manifestBase(value){const u=remoteURL(value,{httpsOnly:true});if(!u.pathname.endsWith('/manifest.json')||u.search)throw Error('Pega el enlace HTTPS completo que termina en /manifest.json; los parámetros de consulta no están admitidos.');u.pathname=u.pathname.slice(0,-'/manifest.json'.length);return u.href.replace(/\/$/,'');}
export function rewritePlaylist(text,base,ticket){if(!text.trimStart().startsWith('#EXTM3U'))throw Error('La fuente no devolvió una lista HLS.');return text.split(/\r?\n/).map(line=>line.startsWith('#')?line.replace(/URI="([^"]+)"/g,(_m,uri)=>`URI="${ticket(remoteURL(new URL(uri,base).href).href)}"`):line.trim()?ticket(remoteURL(new URL(line.trim(),base).href).href):line).join('\n');}
const healthy={async down(){return false;},async fail(){},ok(){}};
export function createAddonsLocalApi({access,deployed=false,health=healthy,request=publicRequest,now=Date.now,load=()=>readFile(privateFile,'utf8').then(JSON.parse).catch(()=>({})),save=async value=>{await mkdir(new URL('.',privateFile),{recursive:true});await writeFile(new URL('./config.tmp',privateFile),JSON.stringify(value),{mode:0o600});await rename(new URL('./config.tmp',privateFile),privateFile);}}={}){
 const cache=new Map(),pending=new Map(),tickets=new Map(),slots=[];let active=0,media=0,saving=false;
 async function json(url,timeout=20000){const {response}=await request(url,{httpsOnly:true,signal:AbortSignal.timeout(timeout)});if(response.statusCode!==200){const challenge=response.headers?.['cf-mitigated']==='challenge';const denied=Error('El complemento respondió HTTP '+response.statusCode+'.');denied.code=challenge?'PROVIDER_CHALLENGE':undefined;response.destroy();throw denied;}return JSON.parse((await readLimited(response)).toString('utf8'));}
 const audioCache=new Map();
 async function probeAudio(url){
  const previous=audioCache.get(url);if(previous&&previous.expires>now())return previous.tracks;
  let tracks=[],up;
  try{({response:up}=await request(url,{headers:{Range:'bytes=0-65535'},signal:AbortSignal.timeout(10000)}));
   if([200,206].includes(up.statusCode)&&/mp2t|octet-stream/i.test(String(up.headers['content-type']||''))){const chunks=[];let size=0;for await(const chunk of up){const part=chunk.subarray(0,65536-size);chunks.push(part);size+=part.length;if(size>=65536)break;}tracks=transportAudioTracks(Buffer.concat(chunks));}
  }catch{}finally{up?.destroy();}
  if(audioCache.size>=50)audioCache.delete(audioCache.keys().next().value);audioCache.set(url,{tracks,expires:now()+90000});return tracks;
 }
 async function deepflixVideo(value,limit=65536){
  const deadline=Date.now()+20000;
  for(let attempt=0;attempt<2;attempt++){let up;try{
   const result=await request(value,{headers:{Range:'bytes=0-'+(limit-1)},signal:AbortSignal.timeout(Math.max(1,deadline-Date.now()))});up=result.response;
   if(!deepflixHost(result.url.href))throw Error('DeepFlix devolvió un servidor de vídeo no admitido.');
   if(up.statusCode!==206){console.warn('CLB DeepFlix probe failed','HTTP',up.statusCode,'host',result.url.hostname,'type',String(up.headers['content-type']||'').slice(0,80));throw Error('DeepFlix respondió HTTP '+up.statusCode+' al solicitar el fragmento de vídeo.');}
   if(! /^(video\/|audio\/|application\/(octet-stream|binary|mp4))/i.test(up.headers['content-type']||''))throw Error('DeepFlix devolvió una respuesta que no es vídeo.');
   const bytes=await readLimited(up,limit),ext=bytes[0]===0x47?'ts':bytes[0]===0x1a&&bytes[1]===0x45?'mkv':bytes.subarray(4,8).toString()==='ftyp'?'mp4':null;
   if(!ext)throw Error('DeepFlix no entregó un formato de vídeo compatible.');
   return {url:result.url.href,ext,tracks:ext==='ts'?transportAudioTracks(bytes):[],head:bytes,total:Number(String(up.headers['content-range']||'').split('/')[1])||0};
  }catch(error){const transient=[500,502,503,504].includes(up?.statusCode)||['ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT','ERR_STREAM_PREMATURE_CLOSE'].includes(error.code);if(attempt===0&&transient&&deadline-Date.now()>500){up?.destroy();await new Promise(resolve=>setTimeout(resolve,250));continue;}throw error;}finally{up?.destroy();}}
 }
 const durationCache=new Map();
 async function deepflixDuration(media){if(media.ext!=='ts'||media.total<=media.head.length)return 0;const old=durationCache.get(media.url);if(old&&old.expires>now())return old.value;let up;try{const end=media.total-1,start=Math.max(0,media.total-262144);const r=await request(media.url,{headers:{Range:`bytes=${start}-${end}`},signal:AbortSignal.timeout(12000)});up=r.response;if(up.statusCode!==206||!deepflixHost(r.url.href))return 0;const value=tsDurationMs(media.head,await readLimited(up,262144));if(durationCache.size>=50)durationCache.delete(durationCache.keys().next().value);durationCache.set(media.url,{value,expires:now()+300000});return value;}catch{return 0;}finally{up?.destroy();}}
 async function configuration(){const data=await load();return data&&typeof data==='object'?data:{};}
 async function base(provider){if(deployed&&!['latinobrid','latadd','deepflix','cinehack','hydra'].includes(provider))throw Error('Fuente no habilitada.');if(!Object.hasOwn(addonProviders,provider))throw Error('Complemento desconocido.');const value=addonProviders[provider].manifest||(await configuration())[provider];if(!value)throw Error('Primero guarda tu enlace personal en Configurar complementos.');if(provider==='hydra'&&new URL(value).origin!=='https://hydra-addon.vercel.app')throw Error('Configuración de Hydra inválida.');
  return manifestBase(value);}
 function acquire(priority){if(active<2){active++;return Promise.resolve();}if(slots.length>=32)return Promise.reject(Error('Hay demasiadas consultas en curso. Reintenta.'));return new Promise(resolve=>slots.push({resolve,priority}));}
 function release(){const preferred=slots.findIndex(s=>s.priority),next=slots.splice(preferred<0?0:preferred,1)[0];if(next)next.resolve();else active--;}
 async function rows(provider,identity,priority=true,refresh=false){if(provider==='lacartoons'&&(identity.kind!=='series'||!classicIds.has(identity.id)))return [];const origin=await base(provider),key=origin+streamPath(identity),previous=cache.get(key);if(!refresh&&previous&&previous.expires>now())return previous.rows;if(pending.has(key))return pending.get(key);
  const task=acquire(priority).then(()=>json(origin+streamPath(identity),priority?(provider==='lacartoons'?50000:20000):8000).finally(release)).then(data=>{if(!Array.isArray(data.streams))throw Error('El complemento no devolvió una lista de opciones.');const rows=data.streams.filter(s=>provider!=='lacartoons'||(s.behaviorHints?.notWebReady!==true&&!s.behaviorHints?.proxyHeaders&&/\b(?:720|1080)p\b/i.test((s.title||'')+' '+(s.name||''))&&!/\b(?:4k|2160p)\b/i.test((s.title||'')+' '+(s.name||''))&&(()=>{try{return new URL(s.url).hostname==='stremio-lacartoons-h7ha.onrender.com';}catch{return false;}})())).slice(0,20).map((s,index)=>{let url;try{url=remoteURL(s.url,{httpsOnly:provider==='hydra'}).href;
    if(provider==='hydra'&&(s.infoHash||s.behaviorHints?.proxyHeaders||s.behaviorHints?.notWebReady))url=undefined;}catch{}return {index,key:createHash('sha256').update(JSON.stringify([s.behaviorHints?.filename||'',s.infoHash||'',s.fileIdx??'',s.name||'',s.title||s.description||''])).digest('hex'),url,title:clean(s.title||s.description||s.name)||'Opción '+(index+1),name:clean(s.name,100),...(provider==='lacartoons'?{language:'Latino'}:{}),notWebReady:s.behaviorHints?.notWebReady===true,unsupported:!url};});if(cache.size>=50)cache.delete(cache.keys().next().value);cache.set(key,{rows,expires:now()+90000});return rows;}).finally(()=>{pending.delete(key);});pending.set(key,task);return task;
 }
 function ticket(url,owner=null){for(const [id,v]of tickets){if(v.expires<now())tickets.delete(id);else if(v.url===url&&v.owner===owner)return '/api/addons-local/media?ticket='+id;}if(tickets.size>=10000)throw Error('Demasiados recursos en esta prueba. Reinicia la reproducción.');const id=randomUUID();tickets.set(id,{url,owner,expires:now()+3*60*60*1000});return '/api/addons-local/media?ticket='+id;}
 async function relay(req,res,p){const entry=tickets.get(p.get('ticket'));if(!entry||entry.expires<now()){res.writeHead(410);res.end('El enlace local expiró. Vuelve a seleccionar la opción.');return;}if(entry.owner){const granted=await access.authorize(req,res);if(!granted)return;if(granted.id!==entry.owner){res.writeHead(403);res.end('Este enlace pertenece a otro dispositivo.');return;}}if(media>=3){res.writeHead(429,{'Retry-After':'5'});res.end('Demasiadas lecturas simultáneas.');return;}const range=req.headers?.range;if(range&&!/^bytes=\d{1,15}-\d{0,15}$/.test(range)){res.writeHead(416);res.end();return;}media++;const abort=new AbortController(),cancel=()=>abort.abort();res.once('close',cancel);let checking=false;const monitor=entry.owner?setInterval(async()=>{if(checking)return;checking=true;try{if((await access.session(req))?.id!==entry.owner)cancel();}catch{cancel();}finally{checking=false;}},15000):null;monitor?.unref();
  try{const {response:up,url}=await request(entry.url,{method:req.method==='HEAD'?'HEAD':'GET',headers:{Accept:'*/*',...(range?{Range:range}:{})},signal:abort.signal});const code=up.statusCode,type=String(up.headers['content-type']||'').toLowerCase();
   if(code===416){up.destroy();res.writeHead(416,{'Cache-Control':'no-store',...(up.headers['content-range']?{'Content-Range':up.headers['content-range']}:{})});res.end();return;}
   if(![200,206].includes(code)){up.destroy();res.writeHead(code===429?429:502,{'Cache-Control':'no-store'});res.end('La fuente de vídeo respondió HTTP '+code+'.');return;}
   const playlist=/mpegurl/.test(type)||url.pathname.endsWith('.m3u8');
   if(!playlist&&!/^(video\/|audio\/|application\/(octet-stream|binary|mp4)|text\/vtt)/.test(type)){up.destroy();res.writeHead(422);res.end('La fuente devolvió una página o formato no admitido.');return;}
   const headers={'Content-Type':type||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
   if(playlist&&req.method!=='HEAD'){const body=rewritePlaylist((await readLimited(up)).toString('utf8'),url.href,url=>ticket(url,entry.owner));res.writeHead(200,{...headers,'Content-Type':'application/vnd.apple.mpegurl'});res.end(body);return;}
   for(const h of ['content-length','content-range','accept-ranges'])if(up.headers[h])headers[h]=up.headers[h];res.writeHead(code,headers);if(req.method==='HEAD'){up.destroy();res.end();}else await pipeline(up,res);
  }catch{if(!res.headersSent){res.writeHead(502,{'Cache-Control':'no-store'});res.end('No se pudo leer el vídeo de la fuente. Vuelve a elegir una opción.');}else res.destroy();}finally{clearInterval(monitor);res.off('close',cancel);media--;}
 }
 const lataddRelay=createLataddRelay({access,configuration,request,now});
 const deepflixRelay=createLataddRelay({access,configuration:async()=>({deepflix:deepflixSecret(await configuration())}),request,now,provider:'deepflix',hostAllowed:deepflixHost,httpsOnly:false});
 const api=async function api(req,res){const u=new URL(req.url,'http://local.invalid'),p=u.searchParams,action=u.pathname.split('/').at(-1);let status=200,body;const peer=req.socket?.remoteAddress;
  if(!deployed&&peer&&!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(peer)){res.writeHead(403);res.end('Prueba disponible solo en esta computadora.');return;}
  if(req.headers?.origin&&req.headers.origin!==(deployed?'https://'+req.headers.host:'http://127.0.0.1:4173')){res.writeHead(403);res.end('Origen no permitido.');return;}
  if(action==='deepflix-media'){await deepflixRelay(req,res,p);return;}
  if(action==='latadd-media'){await lataddRelay(req,res,p);return;}
  if(action==='media'){if(deployed){res.writeHead(404);res.end();return;}await relay(req,res,p);return;}
  try{
   if(action==='status'){const config=await configuration(),authorized=access?!!await access.session(req):true;body={local:!deployed,providers:Object.entries(addonProviders).filter(([id])=>!deployed||['latinobrid','latadd','deepflix','cinehack','hydra'].includes(id)).map(([id,v])=>({id,name:v.name,configured:!!(v.manifest||config[id]),seriesOnly:v.seriesOnly===true,homepage:v.homepage||null,locked:(['latinobrid','latadd','cinehack','hydra'].includes(id)||deployed&&id==='deepflix')&&!authorized}))};}
   else if(action==='config'){
    if(deployed){status=403;throw Error('Configuración privada del servidor.');}
    if(req.method!=='POST'||req.headers?.origin!=='http://127.0.0.1:4173'||!String(req.headers['content-type']).startsWith('application/json')){status=403;throw Error('Guarda la configuración desde la web local 127.0.0.1:4173.');}
    if(access&&!await access.authorize(req,res,'admin'))return;if(saving){status=429;throw Error('Ya se está guardando una configuración.');}saving=true;
    try{const data=JSON.parse((await readLimited(req,10000)).toString('utf8'));if(!['latinobrid','latam','latadd','cinehack','hydra'].includes(data.provider)||typeof data.manifest!=='string')throw Error('Configuración no admitida.');const config=await configuration();if(data.manifest.trim()){const value=data.manifest.trim();manifestBase(value);
    if(data.provider==='cinehack'&&new URL(value).host!=='addontb.cinehack.net')throw Error('Dominio de CineHack inválido.');
    const m=await json(value);if(!Array.isArray(m.resources)||!m.resources.some(r=>r==='stream'||r?.name==='stream'))throw Error('El manifest no anuncia opciones de vídeo.');config[data.provider]=value;}else delete config[data.provider];await save(config);cache.clear();body={saved:true};}finally{saving=false;}
   }else if(action==='links'||action==='resolve'){
    status=400;const identity=addonIdentity(p),provider=p.get('provider');if(!Object.hasOwn(addonProviders,provider))throw Error('Complemento desconocido.');status=200;if((['latinobrid','latadd','cinehack','hydra'].includes(provider)||deployed&&provider==='deepflix')&&access&&!await access.authorize(req,res))return;const options=await rows(provider,identity,true,action==='links'&&p.get('renew')==='1');if(action==='links')body={sources:options.map(({url,...rest})=>rest),note:'Idioma y calidad anunciados por la fuente; pendientes de comprobar en el vídeo.'};else{const index=Number(p.get('index'));if(!p.has('index')||!Number.isInteger(index)||index<0||index>=options.length||!options[index].url){status=400;throw Error('Opción no compatible con esta prueba HTTP.');}if(p.has('variant')&&(options[index].key!==p.get('variant')||options.filter(r=>r.key===p.get('variant')).length!==1)){status=409;throw Error('La lista de archivos cambió. Vuelve a seleccionar una opción.');}if(deployed&&provider==='deepflix'){
     const media=await deepflixVideo(options[index].url),secret=deepflixSecret(await configuration());if(!secret)throw Error('Falta configurar la protección del servidor para DeepFlix.');const names={spa:'Español',jpn:'Japonés',eng:'Inglés',por:'Portugués'},language=[...new Set(media.tracks.map(t=>names[t.language]).filter(Boolean))].join(' / ');const durationMs=p.get('native')==='1'?await deepflixDuration(media):0;body={...(durationMs?{durationMs}:{}),url:p.get('native')==='1'?media.url:'/api/addons-local/deepflix-media?token='+sealLatadd(media.url,secret,req.clbAccess.id,now(),deepflixHost),ext:media.ext,title:options[index].title,localRelay:p.get('native')!=='1',audioTracks:media.tracks,...(language?{language}:{})};
    }else if(deployed&&provider==='latadd'){
     if(!lataddHost(options[index].url))throw Error('LAT-ADD no entregó un servidor admitido.');
     if(p.get('native')==='1')body={url:options[index].url,ext:'mkv',title:options[index].title,localRelay:false};
     else{const secret=(await configuration()).latadd;body={url:'/api/addons-local/latadd-media?token='+sealLatadd(options[index].url,secret,req.clbAccess.id,now()),ext:'mkv',title:options[index].title,localRelay:true};}
    }else if(deployed){
     const expectedOrigin='https://'+req.headers.host;
     let selected=options[index];
     const providerHost=new URL(await base(provider)).hostname;
     for(let attempt=0;attempt<2;attempt++){
      const {response:up,url:direct}=await request(selected.url,{httpsOnly:provider!=='latinobrid',headers:{Range:'bytes=0-1023',Origin:expectedOrigin},signal:AbortSignal.timeout(20000)});
      let renew=false;
      try{
       if(![200,206].includes(up.statusCode))throw Error('El servidor de vídeo respondió HTTP '+up.statusCode+'. Vuelve a seleccionar el archivo.');
       if(!torboxMediaURL(direct.href)){
        if(attempt===0&&provider==='latinobrid'&&direct.hostname===providerHost)renew=true;
        else throw Error(direct.hostname===providerHost?'La fuente todavía no entregó el archivo de vídeo. Vuelve a intentarlo en unos momentos.':'El servidor de vídeo no pertenece a los dominios de TorBox admitidos ('+direct.hostname+').');
       }else{
        if(p.get('native')!=='1'&&!['*',expectedOrigin].includes(up.headers['access-control-allow-origin']))throw Error('El servidor de vídeo no permite reproducir desde esta web (CORS).');
        const chunk=await up[Symbol.asyncIterator]().next(),b=chunk.value||Buffer.alloc(0);
        const ext=b[0]===0x1a&&b[1]===0x45&&b[2]===0xdf&&b[3]===0xa3?'mkv':b.subarray(4,8).toString()==='ftyp'?'mp4':b[0]===0x47?'ts':undefined;
        if(provider!=='latinobrid'&&!ext)throw Error('Formato no compatible.');
        body={url:direct.href,ext,title:selected.title,localRelay:false};
       }
      }finally{up.destroy();}
      if(!renew)break;
      // Renew the same file by stable identity, never switch to a different list index.
      const fresh=await rows(provider,identity,true,true),matches=fresh.filter(row=>row.key===selected.key&&row.url);
      if(matches.length!==1){status=409;throw Error('La lista de archivos cambió. Vuelve a seleccionar una opción.');}
      selected=matches[0];
     }
    }else if(provider==='cinehack'||provider==='hydra'){
     const result=await request(options[index].url,{httpsOnly:true,headers:{Range:'bytes=0-1023'},signal:AbortSignal.timeout(15000)});
     try{
      if(!torboxMediaURL(result.url.href)||![200,206].includes(result.response.statusCode))throw Error('CineHack no entregó un archivo de TorBox compatible.');
      const type=String(result.response.headers['content-type']||'');
      if(!/^(video\/|application\/(octet-stream|mp4))/i.test(type))throw Error('Formato de CineHack no compatible.');
      body=p.get('native')==='1'
       ?{url:result.url.href,title:options[index].title,localRelay:false}
       :{url:ticket(result.url.href,access?req.clbAccess.id:null),title:options[index].title,localRelay:true};
     }finally{result.response.destroy();}
    }else body={url:ticket(options[index].url,['latinobrid','latadd','cinehack','hydra'].includes(provider)&&access?req.clbAccess.id:null),title:options[index].title,localRelay:true,...(provider==='deepflix'?{audioTracks:await probeAudio(options[index].url)}:{})};}
   }else{status=404;throw Error('Ruta desconocida.');}
  }catch(error){if(status===200)status=502;body={error:action==='config'?'No se pudo guardar: comprueba que sea tu manifest HTTPS válido, accesible y con recurso stream.':action==='links'||action==='resolve'?clean(error.message):'No se pudo consultar la configuración local.'};}
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));
 };
 // Sources are asked in order of preference (asking them all at once would double the load on each source).
 // A source that keeps failing is skipped for a short while (see provider-health.mjs), so a dead source
 // cannot make every catalogue check wait for its timeout.
 api.inspect=async identity=>{const config=await configuration();
  const providers=(deployed?['latinobrid','deepflix']:['deepflix','latinobrid','lacartoons']).filter(provider=>(addonProviders[provider].manifest||config[provider])&&!(provider==='lacartoons'&&(identity.kind!=='series'||!classicIds.has(identity.id))));
  if(!providers.length)return {state:'empty'};
  const probe=async provider=>{
   if(await health.down(provider))throw Object.assign(Error('Fuente marcada como caída.'),{code:'PROVIDER_DOWN'});
   try{const options=await rows(provider,identity,false);const playable=options.find(row=>{
    if(!row.url)return false;
    const label=row.name+' '+row.title;
    if(/\b(?:8k|4320p)\b/i.test(label))return false;
    return deployed||!/\b(?:4k|2160p|uhd)\b/i.test(label);
   });if(playable&&deployed&&provider==='deepflix')await deepflixVideo(playable.url,1024);health.ok(provider);return playable?provider:null;}
   catch(error){const reason=error.code||/HTTP (\d{3})/.exec(error.message||'')?.[0]||(/Dirección|Solo se admiten/.test(error.message||'')?'invalid-manifest':error.code||error.name||'request-error');if(error.code==='PROVIDER_CHALLENGE'||/^HTTP (?:401|403|5\d\d)$/.test(reason)||['ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','ABORT_ERR','TimeoutError','ERR_STREAM_PREMATURE_CLOSE'].includes(String(error.code||error.name)))await health.fail(provider);console.warn('CLB source availability failed',provider,reason,'config:'+createHash('sha256').update(String(config[provider]||'')).digest('hex').slice(0,12));throw error;}
  };
  let failed=false;
  for(const provider of providers){try{const found=await probe(provider);if(found)return {state:'available',provider:found};}catch{failed=true;}}
  return {state:failed?'unknown':'empty'};
 };
 api.cacheNamespace=async()=>createHash('sha256').update(JSON.stringify(['availability-v5',deployed,addonProviders,await configuration()])).digest('hex');
 return api;
}
