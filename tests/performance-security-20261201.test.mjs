import test from 'node:test';
import assert from 'node:assert/strict';
import {serveAccess} from '../web-access.mjs';
import {createProviderHealth,visitorKey} from '../provider-health.mjs';
import {createAvailabilityApi} from '../availability-api.mjs';
import {createAccessApi} from '../access-api.mjs';
function response(){return {headers:{},getHeader(k){return this.headers[k.toLowerCase()];},setHeader(k,v){this.headers[k.toLowerCase()]=v;},writeHead(s,h={}){this.status=s;for(const[k,v]of Object.entries(h))this.setHeader(k,v);},end(v){this.body=v;}};}
const env={VERCEL:'1',VERCEL_URL:'clb-test.vercel.app'};
test('public mode lets opted-in responses use the CDN; private mode and errors never do',()=>{
 let r=response();assert.equal(serveAccess({headers:{host:env.VERCEL_URL},url:'/app.js'},r,env),true);
 r.writeHead(200,{'Cache-Control':'no-cache','Vercel-CDN-Cache-Control':'public, s-maxage=60'});assert.equal(r.headers['vercel-cdn-cache-control'],'public, s-maxage=60');assert.equal(r.headers['cache-control'],'no-cache');
 r=response();serveAccess({headers:{host:env.VERCEL_URL},url:'/app.js'},r,env);r.writeHead(200,{'Cache-Control':'public'});assert.equal(r.headers['cache-control'],'private, no-store');
 r=response();serveAccess({headers:{host:env.VERCEL_URL},url:'/api/catalog?x'},r,env);r.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=60');r.writeHead(502,{});assert.equal(r.headers['vercel-cdn-cache-control'],'private, no-store');
 const auth={...env,CLB_REQUIRE_AUTH:'true',CLB_ACCESS_USER:'u',CLB_ACCESS_PASSWORD:'p'};
 r=response();serveAccess({headers:{host:env.VERCEL_URL,authorization:'Basic '+Buffer.from('u:p').toString('base64')},url:'/app.js'},r,auth);r.writeHead(200,{'Vercel-CDN-Cache-Control':'public, s-maxage=60'});assert.equal(r.headers['vercel-cdn-cache-control'],'private, no-store');assert.equal(r.headers['cache-control'],'private, no-store');
});
test('a source that keeps failing is skipped for a while and shared through the store',async()=>{
 let time=1000;const flags=new Map();const store={async flag(k,v){flags.set(k,v);},async flagged(k){return flags.get(k)||null;}};
 const health=createProviderHealth({store,now:()=>time,threshold:2,downMs:120000});
 assert.equal(await health.down('deepflix'),false);await health.fail('deepflix');assert.equal(await health.down('deepflix'),false);await health.fail('deepflix');assert.equal(await health.down('deepflix'),true);
 const other=createProviderHealth({store,now:()=>time});assert.equal(await other.down('deepflix'),true);
 time+=121000;assert.equal(await other.down('deepflix'),false);
 health.ok('latinobrid');await health.fail('latinobrid');assert.equal(await health.down('latinobrid'),false);
});
test('cached availability is always answered; only new checks consume the visitor budget',async()=>{
 let allowed=true,inspected=0;const api=createAvailabilityApi({limiter:async()=>allowed,inspect:async()=>{inspected++;return {state:'available'};}});
 const call=async ids=>{let out;await api({method:'POST',url:'/api/availability/check',headers:{origin:'http://h',host:'h','content-type':'application/json'},async *[Symbol.asyncIterator](){yield JSON.stringify({items:ids.map(id=>({kind:'movie',id}))});}},{writeHead(){},end(b){out=JSON.parse(b);}});return out.results;};
 assert.equal((await call(['tt1000001']))[0].state,'available');allowed=false;
 assert.equal((await call(['tt1000001']))[0].state,'available');
 const limited=(await call(['tt1000002']))[0];assert.equal(limited.state,'unknown');assert.equal(limited.limited,true);assert.equal(inspected,1);
});
test('failed admin logins from one visitor do not lock out another visitor',async()=>{
 const data={codes:{},sessions:{},attempts:{}};const store={async update(fn){return fn(data);}};const a=createAccessApi({env:{},store});
 const login=async ip=>{let status;const body=JSON.stringify({password:'wrong-password'});await a.api({method:'POST',url:'/api/access/login',headers:{host:'h',origin:'http://h','content-type':'application/json','x-real-ip':ip},async *[Symbol.asyncIterator](){yield body;}},{setHeader(){},writeHead(s){status=s;},end(){}});return status;};
 for(let i=0;i<10;i++)await login('203.0.113.9');assert.equal(await login('203.0.113.9'),429);
 assert.notEqual(await login('198.51.100.7'),429);
 assert.notEqual(visitorKey({headers:{'x-real-ip':'1.1.1.1'}}),visitorKey({headers:{'x-real-ip':'1.1.1.2'}}));
});
import {publicMetadata} from '../metadata-cache.mjs';
import {createAddonsLocalApi} from '../addons-local-api.mjs';
import {Readable} from 'node:stream';

test('CDN policy caches exact public metadata paths, never playback URLs or source availability',()=>{
 for(const path of ['/api/catalognet/resolve?kind=movie&id=1','/api/ficha/availability?provider=sh','/api/access/status','/api/library','/api/addons-local/resolve','/api/tv/channel?id=one']){
  const r=response();publicMetadata({method:'GET',url:path},r);r.writeHead(200,{'Cache-Control':'no-store'});assert.equal(r.headers['vercel-cdn-cache-control'],undefined,path);
 }
 const r=response();publicMetadata({method:'GET',url:'/api/series/catalog?q=one'},r);r.writeHead(200);assert.match(r.headers['vercel-cdn-cache-control'],/^public, s-maxage=1800/);
});

test('metadata cache opt-in respects private mode, errors and response cookies',()=>{
 const req={method:'GET',url:'/api/series/catalog',headers:{host:env.VERCEL_URL}};
 for(const status of [400,401,404,429,502]){const r=response();serveAccess(req,r,env);publicMetadata(req,r);r.writeHead(status);assert.equal(r.headers['vercel-cdn-cache-control'],undefined);assert.equal(r.headers['cache-control'],'private, no-store');}
 const r=response();serveAccess(req,r,env);publicMetadata(req,r);r.writeHead(200,{'set-cookie':'test=value; HttpOnly'});assert.equal(r.headers['vercel-cdn-cache-control'],undefined);assert.equal(r.headers['cache-control'],'private, no-store');
 const secured={...req,headers:{...req.headers,authorization:'Basic '+Buffer.from('u:p').toString('base64')}};const locked=response();serveAccess(secured,locked,{...env,CLB_REQUIRE_AUTH:'true',CLB_ACCESS_USER:'u',CLB_ACCESS_PASSWORD:'p'});publicMetadata(secured,locked);locked.writeHead(200);assert.equal(locked.headers['vercel-cdn-cache-control'],'private, no-store');
});

test('repeated rejected logins from one visitor cannot exhaust a global admin bucket',async()=>{
 const data={codes:{},sessions:{},attempts:{}};const api=createAccessApi({env:{},store:{async update(fn){return fn(data);}}});
 async function login(ip){let status;await api.api({method:'POST',url:'/api/access/login',headers:{host:'h',origin:'http://h','content-type':'application/json','x-real-ip':ip},async *[Symbol.asyncIterator](){yield JSON.stringify({password:'wrong-password'});}},{setHeader(){},writeHead(s){status=s;},end(){}});return status;}
 for(let i=0;i<110;i++)await login('203.0.113.9');assert.equal(await login('203.0.113.9'),429);assert.notEqual(await login('198.51.100.7'),429);
});

test('a missing title does not open the circuit for an entire provider',async()=>{
 let failures=0;const api=createAddonsLocalApi({deployed:true,load:async()=>({latinobrid:'https://example.com/private/manifest.json'}),health:{down:async()=>false,fail:async()=>failures++,ok(){}},request:async url=>({response:Object.assign(Readable.from([JSON.stringify({streams:[]})]),{statusCode:String(url).includes('example.com')?404:200,headers:{}})})});
 await api.inspect({kind:'movie',id:'tt1111111'});await api.inspect({kind:'movie',id:'tt2222222'});assert.equal(failures,0);
});


test('provider cooldown survives missing or unavailable Redis for its full duration',async()=>{
 for(const store of [undefined,{flag:async()=>{throw Error('offline');},flagged:async()=>{throw Error('offline');}},{flag:async()=>{},flagged:async()=>null}]){
  let time=1000;const health=createProviderHealth({store,now:()=>time});
  await health.fail('deepflix');await health.fail('deepflix');
  time+=16000;assert.equal(await health.down('deepflix'),true);
  time+=103999;assert.equal(await health.down('deepflix'),true);
  time+=1;assert.equal(await health.down('deepflix'),false);
 }
});
