import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createAddonsLocalApi} from '../addons-local-api.mjs';
function response(bytes,statusCode=200,headers={}){return Object.assign(Readable.from([Buffer.isBuffer(bytes)?bytes:Buffer.from(JSON.stringify(bytes))]),{statusCode,headers});}
async function resolve(api,native=true){let status,body;await api({method:'GET',url:'/api/addons-local/resolve?provider=latinobrid&kind=movie&id=tt21357150&index=0'+(native?'&native=1':''),headers:{host:'clbwemov.vercel.app'}},{writeHead(s){status=s},end(s){body=JSON.parse(s)}});return{status,body};}
function fixture({stuck=false,changed=false,foreign=false,denied=false}={}){
 let lists=0;const attempts=[];const row=(title,url)=>({name:'1080p',title,url});
 const api=createAddonsLocalApi({deployed:true,load:async()=>({latinobrid:'https://example.com/private/manifest.json'}),request:async value=>{
  const url=new URL(value);
  if(url.pathname.includes('/stream/')){lists++;return {response:response({streams:lists===1?[row('A','https://example.com/old')]:[row('B','https://example.com/other'),row(changed?'C':'A','https://example.com/fresh')]})};}
  attempts.push(url.pathname);
  if(url.pathname==='/old'||stuck)return{url:new URL('https://'+(foreign?'untrusted.example':'example.com')+'/waiting'),response:response(Buffer.from('<html>Preparing file</html>'),denied?403:200,{'content-type':'text/html'})};
  assert.equal(url.pathname,'/fresh');return{url:new URL('https://nexus.tb-cdn.io/file'),response:response(Buffer.from('000000206674797069736f6d','hex'),206,{'content-type':'video/mp4','access-control-allow-origin':'https://clbwemov.vercel.app'})};
 }});return{api,attempts,lists:()=>lists};
}
test('native and web resolution renew a provider landing response once and preserve exact file across reordered lists',async()=>{
 for(const native of [true,false]){const f=fixture();const r=await resolve(f.api,native);assert.equal(r.status,200);assert.equal(r.body.ext,'mp4');assert.equal(r.body.title,'A');assert.deepEqual(f.attempts,['/old','/fresh']);assert.equal(f.lists(),2);}
});
test('provider landing recovery is bounded and never returns its page as a video',async()=>{
 const f=fixture({stuck:true});const r=await resolve(f.api);assert.equal(r.status,502);assert.match(r.body.error,/todavía no entregó/);assert.equal(r.body.url,undefined);assert.equal(f.attempts.length,2);
});
test('a changed file cannot silently replace the selected video during recovery',async()=>{
 const f=fixture({changed:true});const r=await resolve(f.api);assert.equal(r.status,409);assert.equal(f.attempts.length,1);
});
test('foreign domains and denied provider responses do not trigger landing recovery',async()=>{
 for(const options of [{foreign:true},{denied:true}]){const f=fixture(options);const r=await resolve(f.api);assert.equal(r.status,502);assert.equal(f.lists(),1);assert.equal(f.attempts.length,1);assert.equal(r.body.url,undefined);}
});
