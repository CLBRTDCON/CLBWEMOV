// Remembers sources that stopped answering so background checks skip them for a while
// instead of waiting for every timeout. Shared through Redis between Vercel instances.
export function createProviderHealth({store,now=Date.now,threshold=2,downMs=120000,memoMs=15000}={}){
 const memo=new Map(),failures=new Map();
 return {
  async down(provider){
   const known=memo.get(provider);if(known&&known.checked>now()-memoMs)return known.until>now();
   let until=known?.until||0;try{until=Math.max(until,Number(await store?.flagged?.('provider-down:'+provider))||0);}catch{}
   memo.set(provider,{until,checked:now()});return until>now();
  },
  async fail(provider){
   const count=(failures.get(provider)||0)+1;failures.set(provider,count);if(count<threshold)return;
   failures.set(provider,0);const until=now()+downMs;memo.set(provider,{until,checked:now()});
   try{await store?.flag?.('provider-down:'+provider,until,Math.ceil(downMs/1000));}catch{}
   console.warn('CLB source marked unavailable',provider,'for',Math.round(downMs/1000),'s');
  },
  ok(provider){failures.set(provider,0);}
 };
}
// Client IP as Vercel reports it, hashed so raw addresses are never stored.
import {createHash} from 'node:crypto';
export function visitorKey(req){const ip=String(req.headers?.['x-real-ip']||String(req.headers?.['x-forwarded-for']||'').split(',')[0]||req.socket?.remoteAddress||'').trim();return createHash('sha256').update('clb-visitor:'+ip).digest('hex').slice(0,24);}
