import test from 'node:test';import assert from 'node:assert/strict';
import {identity,createFichaApi} from '../ficha-api.mjs';
import {detailItem,detailURL,sourceContext} from '../public/ficha-core.mjs';
const film={kind:'movie',id:'27205'},chapter={kind:'series',id:'213375',season:1,episode:2};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
async function query(api,path){let status,body;await api({url:'/api/ficha/'+path,method:'GET'},{writeHead:s=>status=s,end:b=>body=JSON.parse(b)});return {status,body};}
test('ficha validates exact identities and episodes and never accepts a client URL',()=>{for(const params of [{id:'http://127.0.0.1',kind:'movie'},{id:'1',kind:'series',season:1},{id:'1',kind:'series',season:1,episode:0}])assert.throws(()=>identity(new URLSearchParams(params),true));assert.deepEqual(identity(new URLSearchParams(chapter),true),chapter);});
test('Retired providers are never contacted by detail or availability routes',async()=>{
 let calls=0;
 const api=createFichaApi({fetcher:async()=>{calls++;throw Error('unexpected request');}});
 for(const provider of ['facilito','cinesrc','sh']){
  const result=await query(api,'availability?provider='+provider+'&kind=movie&id=27205');
  assert.equal(result.status,404);
 }
 assert.equal((await query(api,'title?kind=movie&id=27205')).status,404);
 assert.equal(calls,0);
});

test('detail links preserve anime identity, section and episode without carrying video URLs',()=>{const u=new URL(detailURL({id:'anilist:123',kind:'anime',section:'anime',name:'Anime'}, {season:2,episode:3}),'http://local');assert.equal(u.pathname,'/ficha');assert.equal(JSON.parse(u.searchParams.get('clb')).id,'anilist:123');assert.equal(u.searchParams.get('season'),'2');assert.equal(u.searchParams.get('episode'),'3');assert.equal(detailURL({id:'abc',kind:'tv',section:'tv',name:'Channel'}),null);});
test('source mapping preserves anime source numbering and rejects unsafe TMDB cross-mapping',()=>{const info={playbackType:'series',tmdbId:'123',imdbId:'tt1234567'},ep={season:2,episode:1,sourceSeason:1,sourceEpisode:14,imdbId:'tt7654321'};assert.equal(sourceContext(info,ep,'facilito'),null);assert.equal(sourceContext(info,ep,'catalognet'),null);assert.deepEqual(sourceContext(info,ep,'sh'),{kind:'series',id:'tt7654321',season:1,episode:14});assert.equal(sourceContext(info,null,'sh'),null);assert.deepEqual(sourceContext({...info,playbackType:'movie'},null,'facilito'),{kind:'movie',id:'123'});});

test('metadata uses IMDb identity and preserves synopsis without depending on CATALOGNET',async()=>{const api=createFichaApi({metadata:async path=>{assert.equal(path,'meta/movie/tt1375666.json');return {meta:{id:'tt1375666',name:'Inception',description:'A synopsis',poster:'https://image.tmdb.org/t/p/w500/a.jpg'}};}});const d=await query(api,'title?kind=movie&id=tt1375666');assert.equal(d.status,200);assert.equal(d.body.imdbId,'tt1375666');assert.equal(d.body.description,'A synopsis');});


test('anime from Crunchyroll and Netflix retains series identity through detail, library and source selection',async()=>{
 const {createLibrary}=await import('../mobile/library.mjs');let saved;const storage={getItem:()=>saved,setItem:(k,v)=>saved=v};
 for(const platform of ['cru','nfx']){
  const original={id:'tt9335498',imdbId:'tt9335498',kind:'series',section:'anime',name:'Demon Slayer',platforms:[platform]};
  const clean=detailItem(original);assert.equal(clean.kind,'series');assert.equal(clean.section,'anime');
  const link=new URL(detailURL(original,{season:2,episode:3}),'https://clbwemov.vercel.app');assert.deepEqual(detailItem(JSON.parse(link.searchParams.get('clb'))),clean);
  const lib=createLibrary({storage});if(!lib.has(clean))assert.equal(lib.toggle(clean),true);lib.remember(clean,{episode:{season:2,episode:3}});
  const restored=createLibrary({storage});assert.equal(restored.favorites()[0].item.section,'anime');assert.deepEqual(restored.history()[0].episode,{season:2,episode:3});
  assert.deepEqual(sourceContext({playbackType:clean.kind,imdbId:clean.imdbId,tmdbId:'85937'},{season:2,episode:3},'sh'),{id:'tt9335498',kind:'series',season:2,episode:3});
 }
 assert.equal(detailItem({id:'tt1234567',kind:'movie',section:'anime',name:'Anime film'}).kind,'movie');
 assert.equal(detailItem({id:'tt1234567',kind:'series',section:'movie',name:'Wrong section'}),null);
});
