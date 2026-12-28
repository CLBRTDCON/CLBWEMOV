import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {publicAddress,remoteURL,publicRequest,torboxCdnDomains,torboxMediaURL,torboxConnectSources} from '../addon-network.mjs';
import {createAddonsLocalApi,addonIdentity,streamPath,manifestBase,rewritePlaylist} from '../addons-local-api.mjs';
import {addonContext,addonCard,installLocalAddons,spanishAudioLabel} from '../public/addons-local.mjs';
import {detailItem,detailURL} from '../public/ficha-core.mjs';
import {exactVariant,recoverablePlayback,within1080,supportedDimensions,wasmResource,spanishTrack,playbackFailure,audioChoices,preferAudioOnStart,selectedAudioValue} from '../public/audio-1080-core.mjs';

const response=(data,statusCode=200,headers={'content-type':'application/json'})=>Object.assign(Readable.from([Buffer.from(typeof data==='string'?data:JSON.stringify(data))]),{statusCode,headers});
async function call(api,path,{method='GET',data,headers={},peer='127.0.0.1'}={}){const req=Readable.from(data?[Buffer.from(JSON.stringify(data))]:[]);Object.assign(req,{url:'/api/addons-local/'+path,method,headers,socket:{remoteAddress:peer}});let status,body;await api(req,{writeHead(code){status=code;},end(text){try{body=JSON.parse(text);}catch{body=text;}}});return {status,body};}
const movie='provider=deepflix&kind=movie&id=tt1375666';

test('deployed Latinobrid resolves to a CORS-compatible TorBox CDN without exposing the personal manifest',async()=>{
 const access={session:async()=>({id:'viewer'}),authorize:async req=>(req.clbAccess={id:'viewer'})};
 const api=createAddonsLocalApi({access,deployed:true,load:async()=>({latinobrid:'https://example.com/private-config/manifest.json'}),request:async url=>String(url).includes('/stream/')?{response:response({streams:[{name:'1080p',url:'https://example.com/private-config/play'}]})}:{url:new URL('https://nexus.tb-cdn.st/file?token=signed'),response:response(Buffer.from([0x1a,0x45,0xdf,0xa3]),206,{'content-type':'application/octet-stream','access-control-allow-origin':'https://clbwemov.vercel.app'})}});
 // Binary fixture must be an actual readable byte stream, not a JSON object.
 const originalResponse=Readable.from([Buffer.from([0x1a,0x45,0xdf,0xa3])]);
 Object.assign(originalResponse,{statusCode:206,headers:{'access-control-allow-origin':'https://clbwemov.vercel.app'}});
 const deployed=createAddonsLocalApi({access,deployed:true,load:async()=>({latinobrid:'https://example.com/private-config/manifest.json'}),request:async url=>String(url).includes('/stream/')?{response:response({streams:[{name:'1080p',url:'https://example.com/private-config/play'}]})}:{url:new URL('https://nexus.tb-cdn.st/file?token=signed'),response:originalResponse}});
 const result=await call(deployed,'resolve?provider=latinobrid&kind=movie&id=tt1375666&index=0',{headers:{host:'clbwemov.vercel.app'}});
 assert.equal(result.status,200);assert.equal(result.body.ext,'mkv');assert.equal(result.body.localRelay,false);assert.equal(JSON.stringify(result).includes('private-config'),false);
 assert.equal((await call(api,'media?ticket=anything')).status,404);
});

test('Latinobrid persists separately, is always enabled when configured and keeps its credential out of public results',async()=>{
 let stored={latadd:'https://example.com/other/manifest.json'};
 const api=createAddonsLocalApi({load:async()=>stored,save:async v=>stored=v,request:async url=>({response:response(String(url).endsWith('manifest.json')?{resources:[{name:'stream'}]}:{streams:[{name:'Latinobrid 1080p',title:'Latino',url:'https://example.com/private-credential/play.mkv'}]})})});
 const data={provider:'latinobrid',manifest:'https://example.com/private-credential/manifest.json'};
 assert.equal((await call(api,'config',{method:'POST',data,headers:{origin:'http://127.0.0.1:4173','content-type':'application/json'}})).status,200);
 assert.ok(stored.latadd);assert.equal(stored.latinobrid,data.manifest);
 const status=await call(api,'status');assert.equal(status.body.providers[0].id,'latinobrid');assert.equal(status.body.providers[0].configured,true);
 const links=await call(api,'links?provider=latinobrid&kind=series&id=tt0903747&season=1&episode=1');
 assert.equal(links.body.sources[0].unsupported,false);assert.equal(JSON.stringify({status,links}).includes('private-credential'),false);
});
test('public addresses exclude private, loopback, metadata and IPv6 transition ranges',()=>{for(const ip of ['127.0.0.1','10.0.0.2','169.254.169.254','100.100.100.200','172.16.0.1','192.168.1.1','198.18.0.2','224.0.0.1','::1','::ffff:127.0.0.1','::ffff:8.8.8.8','fc00::1','fe80::1','2001:db8::1','2002:7f00:1::1'])assert.equal(publicAddress(ip),false,ip);assert.equal(publicAddress('8.8.8.8'),true);assert.equal(publicAddress('2606:4700:4700::1111'),true);});
test('network rejects literal addresses, credentials, custom ports and non HTTP URLs',()=>{for(const u of ['http://127.0.0.1/a','http://[::1]/','http://2130706433/','file:///a','https://user:pass@example.com/a','https://example.com:444/a','http://server.local/a'])assert.throws(()=>remoteURL(u));assert.throws(()=>remoteURL('http://example.com/a',{httpsOnly:true}));});
test('DNS checks every address and fails closed before connection',async()=>{await assert.rejects(publicRequest('https://example.com/',{resolver:async()=>[{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}]}),/red no permitida/);});
test('identity preserves exact series and anime episode numbering',()=>{const id=addonIdentity(new URLSearchParams({kind:'series',id:'tt1234567',season:0,episode:12}));assert.equal(streamPath(id),'/stream/series/tt1234567:0:12.json');assert.deepEqual(addonContext({playbackType:'series',imdbId:'tt1234567'},{season:2,episode:1,sourceSeason:1,sourceEpisode:14}),{id:'tt1234567',kind:'series',season:1,episode:14});assert.equal(addonContext({playbackType:'series',imdbId:'tt1234567'},null),null);assert.throws(()=>addonIdentity(new URLSearchParams({kind:'series',id:'1396',season:1,episode:1})));});
test('manifest keeps private path but rejects query tokens and invalid routes',()=>{assert.equal(manifestBase('https://example.com/private-token/manifest.json'),'https://example.com/private-token');for(const u of ['http://example.com/manifest.json','https://example.com/manifest.json?token=secret','https://example.com/api'])assert.throws(()=>manifestBase(u));});
test('stream options hide origin URLs and cache queries without claiming language verified',async()=>{let count=0;const api=createAddonsLocalApi({request:async()=>{count++;return {response:response({streams:[{name:'DeepFlix',description:'Latino 720p https://example.com/private',url:'http://example.com/movie.mp4',behaviorHints:{notWebReady:true}},{name:'Torrent',infoHash:'a'}]})};}});const a=await call(api,'links?'+movie),b=await call(api,'links?'+movie);assert.equal(a.status,200);assert.equal(count,1);assert.deepEqual(a,b);assert.equal(a.body.sources[0].notWebReady,true);assert.equal(a.body.sources[1].unsupported,true);assert.equal(JSON.stringify(a).includes('http://example'),false);assert.equal(JSON.stringify(a).includes('https://example'),false);});
test('missing config is explicit; invalid input and unsupported sources do not resolve',async()=>{const api=createAddonsLocalApi({load:async()=>({}),request:async()=>({response:response({streams:[{infoHash:'a'}]})})});assert.match((await call(api,'links?'+movie.replace('deepflix','latam'))).body.error,/enlace personal/);assert.equal((await call(api,'links?'+movie.replace('deepflix','__proto__'))).status,400);assert.equal((await call(api,'resolve?'+movie+'&index=0')).status,400);assert.equal((await call(api,'links?provider=deepflix&kind=movie&id=http://localhost')).status,400);});
test('personal configuration requires local same-origin JSON and never returns token',async()=>{let stored={};const api=createAddonsLocalApi({load:async()=>stored,save:async v=>stored=v,request:async()=>({response:response({resources:['stream']})})});const data={provider:'latam',manifest:'https://example.com/private-token/manifest.json'},headers={origin:'http://127.0.0.1:4173','content-type':'application/json'};assert.equal((await call(api,'config',{method:'POST',data})).status,403);assert.equal((await call(api,'config',{method:'POST',data,headers:{...headers,origin:'https://evil.example'}})).status,403);assert.equal((await call(api,'config',{method:'POST',data,headers,peer:'10.0.0.2'})).status,403);assert.equal((await call(api,'config',{method:'POST',data,headers})).status,200);assert.equal(stored.latam,data.manifest);const status=await call(api,'status');assert.equal(status.body.providers.find(p=>p.id==='latam').configured,true);assert.equal(JSON.stringify(status).includes('private-token'),false);await call(api,'config',{method:'POST',data:{...data,manifest:''},headers});assert.equal(stored.latam,undefined);});
test('playlist rewrites relative segments, media lists, keys and maps into opaque tickets',()=>{const urls=[];const text='#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXT-X-MAP:URI="init.mp4"\n../segment.ts\nhttps://cdn.example.com/a.ts';const rewritten=rewritePlaylist(text,'https://example.com/hls/list.m3u8',u=>{urls.push(u);return '/local/'+urls.length;});assert.deepEqual(urls,['https://example.com/hls/key.bin','https://example.com/hls/init.mp4','https://example.com/segment.ts','https://cdn.example.com/a.ts']);assert.equal(rewritten.includes('https://'),false);assert.throws(()=>rewritePlaylist('#EXTM3U\nfile:///etc/passwd','https://example.com/',()=>''));});
test('relay preserves Range and streams binary without exposing provider redirect or cookies',async t=>{let deliveredRange;const api=createAddonsLocalApi({request:async(url,options)=>String(url).includes('/stream/')?{response:response({streams:[{name:'File',url:'http://example.com/a.mkv'}]})}:{url:new URL(url),response:response('abcd',206,{'content-type':'video/x-matroska','content-range':'bytes 0-3/100','content-length':'4','set-cookie':'secret=1'})},load:async()=>({})});const resolve=await call(api,'resolve?'+movie+'&index=0');const path=resolve.body.url;assert.match(path,/^\/api\/addons-local\/media\?ticket=/);const server=http.createServer((req,res)=>{deliveredRange=req.headers.range;void api(req,res);});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());const r=await new Promise((resolve,reject)=>http.get('http://127.0.0.1:'+server.address().port+path,{headers:{Range:'bytes=0-3',Connection:'close'}},resolve).on('error',reject));assert.equal(r.statusCode,206);assert.equal(r.headers['content-range'],'bytes 0-3/100');assert.equal(r.headers['set-cookie'],undefined);let body='';for await(const part of r)body+=part.toString();assert.equal(body,'abcd');assert.equal(deliveredRange,'bytes=0-3');});
test('AVPlayer uses addon endpoint, same-origin ticket and Spanish audio with separate provider history and Spanish audio',async()=>{
 const html=await readFile(new URL('../public/audio-1080.html',import.meta.url),'utf8'),ids=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{value:'',textContent:'',replaceChildren(){}}]));
 const document={getElementById:id=>ids.get(id),querySelector:()=>({}),addEventListener(){}};let engine;const calls=[];
 class Player{constructor(){engine=this;this.handlers={};}on(name,fn){(this.handlers[name]??=[]).push(fn);}async destroy(){}async load(source,options){this.source=source;this.options=options;}getStreams(){return[{id:0,codecparProxy:{codecType:0,width:1280,height:720}},{id:1,codecparProxy:{codecType:1},metadata:{language:'spa'}},{id:2,codecparProxy:{codecType:3,codecId:94225}}];}async selectAudio(id){this.audio=id;}getDuration(){return 120000n;}getSelectedAudioStreamId(){return this.audio??-1;}async play(options){this.playOptions=options;this.playing=true;for(const fn of this.handlers.played||[])await fn();}}
 const item={id:'tt1375666',kind:'movie',section:'movie',name:'Origen'},query=new URLSearchParams({from:'ficha',addon:'deepflix',kind:'movie',id:'tt1375666',index:0,clb:JSON.stringify(item)});
 const context={document,URL,URLSearchParams,AbortController,AbortSignal,DOMException,Date,BigInt,Intl,setTimeout,clearTimeout,isSecureContext:true,AudioWorkletNode:function(){},AVPlayer:Player,preparePlayerLanguage(){},localizePlayer(){},installWebPlayerControls(){},createLibrary:()=>({find:()=>null,remember(_item,record){assert.equal(record.provider,'deepflix');},progress(){}}),detailItem,detailURL,addonCard,spanishAudioLabel,exactVariant,recoverablePlayback,within1080,supportedDimensions,wasmResource,spanishTrack,playbackFailure,audioChoices,preferAudioOnStart,selectedAudioValue,location:{href:'http://127.0.0.1:4173/reproductor?'+query},addEventListener(){},fetch:async (path,options)=>{calls.push(path);if(options?.method==='HEAD')return {ok:true,headers:{get:()=> 'application/octet-stream'}};if(options?.headers?.Range)return {ok:true,body:new ReadableStream({start(c){c.enqueue(new Uint8Array([0x1a,0x45,0xdf,0xa3,0,0,0,0,0,0,0,0]));c.close();}})};return{ok:true,json:async()=>path.includes('/links?')?{sources:[{index:0,name:'DeepFlix',unsupported:false}]}:{url:'/api/addons-local/media?ticket=test'}};}};context.window=context;vm.createContext(context);
 vm.runInContext((await readFile(new URL('../public/audio-1080.mjs',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,''),context);await new Promise(setImmediate);
 assert.equal(calls.length,4);assert.ok(calls.slice(0,2).every(p=>p.startsWith('/api/addons-local/')&&p.includes('provider=deepflix')&&p.includes('id=tt1375666')));assert.equal(engine.source,'http://127.0.0.1:4173/api/addons-local/media?ticket=test');assert.equal(engine.options.ext,'mkv');assert.equal(engine.audio,1);assert.equal(engine.playing,true);assert.equal(engine.playOptions.subtitle,false);assert.equal(engine.playOptions.audio,true);assert.doesNotMatch(ids.get('audio-title').textContent,/undefined/);
});
test('automatic file panel ignores stale episode results and never queries unconfigured addons',async()=>{
 class Element{constructor(){this.children=[];this.value='';}setAttribute(k,v){this[k]=v;}append(...children){this.children.push(...children);}replaceChildren(){this.children=[];}}
 const ids=new Map(['local-addons','quality-options','addons-status','addons-results','addons-save','addons-manifest','addons-config-status','addons-config-provider'].map(id=>[id,new Element()]));const document={getElementById:id=>ids.get(id),createElement:()=>new Element()};let selected={season:1,episode:1};const deferred=new Map(),requests=[];
 const fetcher=async path=>{requests.push(path);if(path.endsWith('/status'))return{ok:true,json:async()=>({providers:[{id:'deepflix',configured:true},{id:'latam',configured:false},{id:'latadd',configured:false}]})};const ep=new URL(path,'http://local').searchParams.get('episode');return new Promise(resolve=>deferred.set(ep,resolve));};
 const options=installLocalAddons({document,fetch:fetcher,item:{kind:'series',section:'series',id:'tt0903747',name:'Breaking Bad'},info:{playbackType:'series',imdbId:'tt0903747'},episode:()=>selected});
 const first=options.refresh();await new Promise(setImmediate);selected={season:1,episode:2};const second=options.refresh();await new Promise(setImmediate);
 const result=title=>({ok:true,json:async()=>({sources:[{index:1,title:'Release with no size in title',name:'Latinobrid 4K Latino'},{index:0,title,name:'DeepFlix Latino'}]})});deferred.get('2')(result('Episode two 720p'));await second;deferred.get('1')(result('Episode one 720p'));await first;
 const links=ids.get('addons-results').children;
 const [hd,full,uhd]=ids.get('quality-options').children;
 assert.equal(full.disabled,true);
 assert.equal(hd.disabled,false);
 assert.equal(uhd.disabled,false);
 assert.equal(links.length,2);
 assert.equal(links[0].hidden,true);
 assert.equal(links[1].hidden,false);
 uhd.onclick();
 assert.equal(links[0].hidden,false);
 assert.equal(links[1].hidden,true);
 assert.equal(new URL(links[0].href,'http://local').searchParams.get('episode'),'2');assert.ok(requests.every(path=>!path.includes('provider=latam')&&!path.includes('provider=latadd')));assert.match(ids.get('addons-status').textContent,/2 archivo/);options.dispose();
});

test('background catalogue checks queue behind two slots and foreground source selection takes priority',async()=>{
 let active=0,peak=0;const order=[],releases=[];let started;
 const initial=new Promise(resolve=>started=resolve);
 const api=createAddonsLocalApi({deployed:true,load:async()=>({latinobrid:'https://example.com/private/manifest.json'}),request:async url=>{active++;peak=Math.max(peak,active);order.push(String(url).match(/tt[0-9]+/)[0]);if(order.length===2)started();if(order.length<=2)await new Promise(resolve=>releases.push(resolve));active--;return {response:response({streams:[{name:'1080p',url:'https://example.com/video.mp4'}]})};}});
 const background=Promise.all(['tt1234567','tt1234568','tt1234569'].map(id=>api.inspect({id,kind:'movie'})));await initial;
 const foreground=call(api,'links?provider=latinobrid&kind=movie&id=tt1234570');
 // Hold both upstream slots until the foreground handler has queued its request.
 await new Promise(setImmediate);releases.forEach(resolve=>resolve());
 const [rows,selected]=await Promise.all([background,foreground]);assert.equal(peak,2);assert.ok(rows.every(r=>r.state==='available'));assert.equal(selected.status,200);assert.equal(order[2],'tt1234570');
});

test('renewed addon lists retain file keys across signed URL changes and reject stale index races',async()=>{
 let version=0,calls=0;
 const stream=(name)=>({name:'1080p',title:name,behaviorHints:{filename:name+'.mkv'},url:`https://example.com/${name}?token=${version}`});
 const api=createAddonsLocalApi({load:async()=>({}),request:async()=>{calls++;return {response:response({streams:version?[stream('B'),stream('A')]:[stream('A'),stream('B')]})};}});
 const first=await call(api,'links?'+movie);const key=first.body.sources[0].key;assert.match(key,/^[a-f0-9]{64}$/);assert.equal(JSON.stringify(first).includes('token='),false);
 version=1;const second=await call(api,'links?'+movie+'&renew=1');assert.equal(calls,2);assert.equal(second.body.sources[1].key,key);
 assert.equal((await call(api,'resolve?'+movie+'&index=0&variant='+key)).status,409);
 assert.equal((await call(api,'resolve?'+movie+'&index=1&variant='+key)).status,200);
});


test('local availability skips LAT-ADD while retaining its manual web configuration',async()=>{
 const queried=[];const api=createAddonsLocalApi({load:async()=>({latadd:'https://example.com/private-access/manifest.json'}),request:async url=>{queried.push(String(url));return {response:response({streams:[]})};}});
 assert.deepEqual(await api.inspect({kind:'movie',id:'tt1375666'}),{state:'empty'});
 assert.equal(queried.some(url=>url.includes('private-access')),false);const status=await call(api,'status');assert.equal(status.body.providers.find(p=>p.id==='latadd').configured,true);assert.equal(JSON.stringify(status.body).includes('private-access'),false);
});


test('TorBox CDN rotation resolves on every documented domain and browser policy permits those domains',async()=>{
 const access={session:async()=>({id:'viewer'}),authorize:async req=>(req.clbAccess={id:'viewer'})};
 for(const domain of torboxCdnDomains){
  const direct='https://nexus-144.enam.'+domain+'/file?token=signed';
  assert.equal(torboxMediaURL(direct),true);assert.ok(torboxConnectSources.includes('https://*.'+domain));
  const api=createAddonsLocalApi({access,deployed:true,load:async()=>({latinobrid:'https://example.com/private/manifest.json'}),request:async url=>String(url).includes('/stream/')?{response:response({streams:[{name:'1080p',url:'https://example.com/play'}]})}:{url:new URL(direct),response:Object.assign(Readable.from([Buffer.from([0x1a,0x45,0xdf,0xa3])]),{statusCode:206,headers:{'access-control-allow-origin':'https://clbwemov.vercel.app'}})}});
  const resolved=await call(api,'resolve?provider=latinobrid&kind=movie&id=tt1375666&index=0',{headers:{host:'clbwemov.vercel.app'}});
  assert.equal(resolved.status,200,domain);assert.equal(resolved.body.ext,'mkv');assert.equal(resolved.body.url,direct);
 }
 for(const url of ['https://tb-cdn.io.evil.test/file','https://not-tb-cdn.io/file','http://nexus.tb-cdn.io/file','https://u:p@nexus.tb-cdn.io/file','https://nexus.tb-cdn.io:444/file','https://nexus.tb-cdn.io/file#x'])assert.equal(torboxMediaURL(url),false,url);
 const server=await readFile(new URL('../server.mjs',import.meta.url),'utf8');assert.ok(server.includes('"+torboxConnectSources+"'));
});


test('playback labels show quality, title and language without source branding',()=>{
 const card=addonCard({name:'[TB ⚡] Latinobrid 1080p',title:'🌐 Latino 📁 Dragon.Ball.Super.1080p 💾 2.4 GB'},{name:'Dragon Ball Super: Beerus'},{id:'latinobrid',name:'Latinobrid · TorBox'},null);
 assert.equal(card.title,'1080p · Dragon Ball Super: Beerus · Latino');assert.doesNotMatch(card.title+' '+card.note,/Latinobrid|TorBox|\[TB|⚡/);
});

test('Spanish audio excludes subtitles alone and ambiguous release labels',()=>{
 for(const title of ['English · Subs Español','ENG HIN MULTi','Dual','Idioma sin especificar','Inglés subtitulado en español'])assert.equal(spanishAudioLabel({title}),null);
 for(const title of ['Latino / Inglés','Castellano','🌐 SPA ENG','Español latino'])assert.ok(spanishAudioLabel({title}));
});
