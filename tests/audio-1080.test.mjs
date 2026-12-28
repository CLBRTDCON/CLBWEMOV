import test from 'node:test';import assert from 'node:assert/strict';import {readFile}from'node:fs/promises';import{createHash}from'node:crypto';
import{within1080,supportedDimensions,wasmResource,spanishTrack,playbackFailure}from'../public/audio-1080-core.mjs';
test('audio experiment rejects 4K and unknown advertised resolutions',()=>{for(const quality of ['4K HDR','2160p','4K / 1080p','unknown',''])assert.equal(within1080(quality),false);for(const quality of ['1080p DUAL','720p','Full HD 1080'])assert.equal(within1080(quality),true);});
test('parsed video dimensions enforce maximum 1080 before play',()=>{const stream=(w,h)=>({codecparProxy:{codecType:0,width:w,height:h}});assert.equal(supportedDimensions([stream(1920,1080)]),true);for(const streams of [[],[stream(3840,2160)],[stream(1920,0)],[stream(1920,1080),stream(3840,2160)]])assert.equal(supportedDimensions(streams),false);});
test('codec mapping uses local Dolby decoders and no silent AAC substitution',()=>{assert.match(wasmResource('decoder',86019),/decode\/ac3(?:-atomic)?\.wasm$/);assert.match(wasmResource('decoder',86056),/decode\/eac3(?:-atomic)?\.wasm$/);assert.throws(()=>wasmResource('decoder',999999));});
test('Spanish track is selected by metadata, not merely audio track number',()=>{const audio=(id,language)=>({id,codecparProxy:{codecType:1},metadata:{language}});assert.equal(spanishTrack([audio(1,'eng'),audio(7,'spa')]).id,7);assert.equal(spanishTrack([audio(1,'eng')]),undefined);});
test('vendored distribution hashes match and Dolby wasm modules compile',async()=>{const root=new URL('../public/vendor/libmedia/',import.meta.url),manifest=JSON.parse(await readFile(new URL('MANIFEST.json',root)));for(const asset of manifest.files){const bytes=await readFile(new URL(asset.file,root));assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256,asset.file);if(/decode\/(?:e?ac3|mjpeg|png)(?:-atomic)?\.wasm$/.test(asset.file))await WebAssembly.compile(bytes);}});

import vm from'node:vm';
test('MJPEG can be decoded and cover art is excluded from the video resolution limit',()=>{assert.match(wasmResource('decoder',7),/decode\/mjpeg(?:-atomic)?\.wasm$/);const main={codecparProxy:{codecType:0,width:1920,height:1080}},cover={disposition:0x400,codecparProxy:{codecType:0,width:3000,height:3000}};assert.equal(supportedDimensions([main,cover]),true);assert.equal(supportedDimensions([cover]),false);});
test('vendored Playrate handles callbacks after player reference disappears and applies rate while bound',async()=>{const source=await readFile(new URL('../public/vendor/libmedia/avplayer.js',import.meta.url),'utf8');const start=source.indexOf('22537:(e,t,i)=>{'),end=source.indexOf('},22707:',start);assert.ok(start>=0&&end>start);const factory=vm.runInNewContext('('+source.slice(start+6,end)+'})');const exports={};const require=id=>id===13321?{qh:(list,value)=>list.indexOf(value)}:id===8339?{Jt:()=>1,hZ(){}}:'';require.d=(target,defs)=>{for(const[key,get]of Object.entries(defs))Object.defineProperty(target,key,{get});};require.n=mod=>()=>mod;factory({},exports,require);const component=exports.A;let player;const rates=[],removed=[];const ctx={get:key=>key==='player'?player:key==='list'?[2,1]:1};assert.doesNotThrow(()=>component.afterMount.call(ctx));assert.doesNotThrow(()=>component.watchers.index.call(ctx,1));assert.doesNotThrow(()=>component.beforeDestroy.call(ctx));player={setPlaybackRate:rate=>rates.push(rate),off:name=>removed.push(name)};component.afterMount.call(ctx);component.watchers.index.call(ctx,1);component.beforeDestroy.call(ctx);assert.deepEqual(rates,[1,1]);assert.equal(removed.length,1);});

test('PNG attachments have a local decoder without changing the original video or audio codec',()=>{assert.match(wasmResource('decoder',61),/decode\/png(?:-atomic)?\.wasm$/);assert.match(wasmResource('decoder',27),/decode\/h264(?:-atomic)?\.wasm$/);assert.match(wasmResource('decoder',86056),/decode\/eac3(?:-atomic)?\.wasm$/);});

test('player diagnostics preserve typed error codes and redact temporary video links',()=>{assert.equal(playbackFailure([{message:'Failed to fetch https://storage.example/movie?token=secret'}]),'Failed to fetch [enlace temporal]');assert.equal(playbackFailure(-5),'Código -5');assert.equal(playbackFailure({code:403}),'Código 403');assert.ok(playbackFailure(null).length>0);});

test('UHD is opt-in and remains bounded by 3840 × 2160',()=>{
 const video=(width,height)=>[{codecpar:{codecType:0,width,height}}];
 assert.equal(supportedDimensions(video(3840,2160)),false);
 assert.equal(supportedDimensions(video(3840,2160),true),true);
 assert.equal(supportedDimensions(video(4096,2160),true),false);
 assert.equal(supportedDimensions(video(3840,0),true),false);
});

test('SubRip probing during MKV analysis does not abort playback',()=>{
 assert.equal(wasmResource('decoder',94225,3),null);
 assert.throws(()=>wasmResource('decoder',99999,1),/Códec/);
});
