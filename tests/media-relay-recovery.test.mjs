import http from 'node:http';
import {deepflixHost} from '../deepflix-media.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {Readable} from 'node:stream';
import {createLataddRelay,sealLatadd} from '../latadd-media.mjs';
const url='https://node1.lat-add.com/video.mkv',secret='test-private-secret',owner='existing-viewer';
const response=(status,body=Buffer.from([1,2,3,4]))=>Object.assign(Readable.from([body]),{statusCode:status,headers:{'content-type':status===206?'video/x-matroska':'text/plain','content-range':status===416?'bytes */100':'bytes 0-3/100','content-length':String(body.length)}});
async function run(statuses){let calls=0,status,body,headers;const relay=createLataddRelay({access:{authorize:async()=>({id:owner})},configuration:async()=>({latadd:secret}),request:async(_url,opts)=>{assert.equal(opts.headers.Range,'bytes=0-3');const code=statuses[Math.min(calls++,statuses.length-1)];return {url:new URL(url),response:response(code)};}});await relay({method:'GET',headers:{range:'bytes=0-3'}},{writeHead(s,h){status=s;headers=h},end(b){body=b}},new URLSearchParams({token:sealLatadd(url,secret,owner)}));return{calls,status,body,headers};}
test('one transient upstream failure retries the same range before sending any response',async()=>{const r=await run([503,206]);assert.equal(r.calls,2);assert.equal(r.status,206);assert.deepEqual(r.body,Buffer.from([1,2,3,4]));});
test('persistent upstream failure is bounded to two attempts',async()=>{const r=await run([503]);assert.equal(r.calls,2);assert.equal(r.status,502);});
test('upstream access rejection is not retried and EOF range status is preserved',async()=>{const denied=await run([403]);assert.equal(denied.calls,1);assert.equal(denied.status,502);const eof=await run([416]);assert.equal(eof.calls,1);assert.equal(eof.status,416);assert.equal(eof.headers['Content-Range'],'bytes */100');});

for(const provider of ['latadd','deepflix'])test(`${provider} range relay returns a single Content-Length over real HTTP`,async()=>{
 const media=provider==='deepflix'?'http://video.swzablvpm.com/test.ts':url;
 const hostAllowed=provider==='deepflix'?deepflixHost:undefined;
 const relay=createLataddRelay({access:{authorize:async()=>({id:owner})},configuration:async()=>({[provider]:secret}),provider,hostAllowed,
  request:async()=>({url:new URL(media),response:response(206)})});
 const token=sealLatadd(media,secret,owner,Date.now(),hostAllowed);
 const server=http.createServer((req,res)=>{relay(req,res,new URLSearchParams({token})).catch(()=>res.destroy());});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const r=await fetch(`http://127.0.0.1:${server.address().port}/media`,{headers:{Range:'bytes=0-3'},signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,206);assert.equal(r.headers.get('content-length'),'4');assert.equal(r.headers.get('content-range'),'bytes 0-3/100');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),Buffer.from([1,2,3,4]));
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
