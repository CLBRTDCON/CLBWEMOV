import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {readLimited} from './addon-network.mjs';
export function lataddHost(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(u.hostname==='lat-add.com'||u.hostname.endsWith('.lat-add.com'));}catch{return false;}}
const key=(secret,owner)=>createHash('sha256').update(secret+'\0'+owner).digest();
export function sealLatadd(url,secret,owner,now=Date.now(),hostAllowed=lataddHost){if(!secret||!owner||!hostAllowed(url))throw Error('Enlace de vídeo no admitido.');const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(secret,owner),iv),data=Buffer.concat([cipher.update(JSON.stringify({url,expires:now+3*3600000})),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64url');}
export function openLatadd(token,secret,owner,now=Date.now(),hostAllowed=lataddHost){try{if(!token||token.length>16000||!secret||!owner)throw Error();const b=Buffer.from(token,'base64url'),cipher=createDecipheriv('aes-256-gcm',key(secret,owner),b.subarray(0,12));cipher.setAuthTag(b.subarray(12,28));const data=JSON.parse(Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]));if(data.expires<=now||!hostAllowed(data.url))throw Error();return data.url;}catch{throw Error('El enlace expiró o pertenece a otro dispositivo.');}}
export function createLataddRelay({access,configuration,request,now=Date.now,provider='latadd',hostAllowed=lataddHost,httpsOnly=true}){return async(req,res,p)=>{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD','Cache-Control':'no-store'});res.end();return;}
 const viewer=await access?.authorize(req,res);if(!viewer)return;
 let url;try{url=openLatadd(p.get('token'),(await configuration())[provider],viewer.id,now(),hostAllowed);}catch{res.writeHead(410,{'Cache-Control':'no-store'});res.end('Vuelve a seleccionar el archivo desde tu cuenta.');return;}
 const range=req.headers?.range;let bounded=range;
 if(req.method!=='HEAD'){const m=/^bytes=(\d{1,15})-(\d{0,15})$/.exec(range||'');if(!m||!m[2]||Number(m[2])<Number(m[1])||Number(m[2])-Number(m[1])+1>3*1024*1024){res.writeHead(416,{'Cache-Control':'no-store'});res.end('Se requiere una lectura parcial de hasta 3 MB.');return;}}
 const deadline=Date.now()+25000,abort=new AbortController();
 const cancel=()=>{if(!res.writableEnded)abort.abort();};res.once?.('close',cancel);
 try{
  for(let attempt=0;attempt<2;attempt++){
   let up,upstreamHost;
   try{
    const remaining=deadline-Date.now();if(remaining<=0)throw Object.assign(Error(),{code:'DEADLINE'});
    const r=await request(url,{httpsOnly,method:req.method==='HEAD'?'HEAD':'GET',headers:bounded?{Range:bounded}:{},signal:AbortSignal.any([abort.signal,AbortSignal.timeout(remaining)])});up=r.response;upstreamHost=r.url.hostname;
    if(!hostAllowed(r.url.href))throw Object.assign(Error(),{code:'SOURCE_HOST'});
    if(up.statusCode===416){const headers={'Cache-Control':'no-store'};if(up.headers['content-range'])headers['Content-Range']=up.headers['content-range'];res.writeHead(416,headers);res.end();return;}
    if(![200,206].includes(up.statusCode))throw Object.assign(Error(),{code:'SOURCE_HTTP'});
    if(! /^(video\/|audio\/|application\/(octet-stream|binary|mp4))/i.test(up.headers['content-type']||''))throw Object.assign(Error(),{code:'SOURCE_MIME'});
    const headers={'Content-Type':up.headers['content-type']||'application/octet-stream','Cache-Control':'private, no-store','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'};
    for(const [input,output] of [['content-length','Content-Length'],['content-range','Content-Range']])if(up.headers[input])headers[output]=up.headers[input];
    if(req.method==='HEAD'){res.writeHead(up.statusCode,headers);res.end();return;}
    if(up.statusCode!==206)throw Object.assign(Error(),{code:'SOURCE_RANGE'});
    const data=await readLimited(up,3*1024*1024);if(abort.signal.aborted)return;
    res.writeHead(206,{...headers,'Content-Length':data.length});res.end(data);return;
   }catch(error){
    if(abort.signal.aborted||res.destroyed)return;
    const status=up?.statusCode||0,code=error.code||error.name||'read-error';
    const transient=([500,502,503,504].includes(status)||['ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT','ERR_STREAM_PREMATURE_CLOSE'].includes(code))&&code!=='SOURCE_HOST';
    const retry=attempt===0&&transient&&deadline-Date.now()>500;
    console.warn('CLB media fragment failed',provider,'HTTP',status,'host',upstreamHost||'connection','type',String(up?.headers?.['content-type']||'').slice(0,80),'reason',code,'retry',retry);
    if(retry){up?.destroy();await new Promise(resolve=>setTimeout(resolve,250));continue;}
    if(!res.headersSent){res.writeHead(502,{'Cache-Control':'no-store'});res.end('No se pudo leer este segmento. Vuelve a seleccionar el archivo.');}else res.destroy();return;
   }finally{up?.destroy();}
  }
 }finally{res.off?.('close',cancel);}

};}
