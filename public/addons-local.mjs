export function addonContext(info,episode){if(!info||info.playbackType!=='movie'&&(!episode||episode.locked||episode.upcoming))return null;const id=episode?.imdbId||info.imdbId;if(!/^tt\d{5,12}$/.test(id||''))return null;return {id,kind:info.playbackType==='movie'?'movie':'series',...(info.playbackType==='movie'?{}:{season:episode.sourceSeason??episode.season,episode:episode.sourceEpisode??episode.episode})};}
export function spanishAudioLabel(row){
 const text=[row.language,row.title,row.name].filter(Boolean).join(' ')
  .normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
 const audio=text.split(/(?:\b(?:sub(?:s|titulos?|titulado[s]?|titles?)?|vost|cc)\b|💬|📝)/u)[0];
 if(/\b(?:latino(?:americano)?|latam|es[-_]mx|es[-_]419|spa[-_]lat)\b/.test(audio))return 'Latino';
 if(/\b(?:castellano|es[-_]es)\b/.test(audio))return 'Castellano';
 if(/\b(?:espanol|spanish|spa|esp)\b/.test(audio)||/^es(?:[-_]|$)/i.test(row.language||''))return 'Español';
 return null;
}
export function addonCard(row,item,provider,episode){
 const label=(row.name||'')+' '+(row.title||'');
 const quality=/\b(?:4k|2160p|UHD)\b/i.test(label)?'4K':label.match(/\b(360|480|720|1080)p\b/i)?.[0].toLowerCase()||'Calidad sin declarar';
 // Labels are provider declarations, not verification of the selected audio track. DUAL alone is never a language.
 const audio=row.title?.match(/🌐\s*([^📁💾📦✨🎬🔗\n]+)/u)?.[1]?.trim();
 const audioText=audio||label;
 const languages=[[/\blatino\b|(?:^|[\s._/-])lat(?:$|[\s._/-])/i,'Latino'],[/\bcastellano\b|español de españa/i,'Castellano'],[/\bingl[eé]s\b|\benglish\b/i,'Inglés'],[/\bsueco\b/i,'Sueco'],[/\bjapon[eé]s\b/i,'Japonés']].filter(([pattern])=>pattern.test(audioText)).map(([,name])=>name);
 const language=row.language||audio||languages.join(' / ')||(/\bespa[nñ]ol\b|\bspa\b/i.test(label)?'Español':'Idioma sin especificar');
 const size=label.match(/\b\d+(?:[.,]\d+)?\s*(?:GB|MB|TB)\b/i)?.[0];
 return {quality,title:[quality,item.name||'Título',language.replace(/\s*\/\s*/g,' / ')].join(' · '),note:[episode?`T${episode.season} · E${episode.episode}`:null,size,'Idioma anunciado por la fuente'].filter(Boolean).join(' · ')};
}
function qualitySelector(document,group){
 if(!group)return;
 group.replaceChildren();
 const choices=new Map();
 let chosen=null;
 const render=()=>{
  const active=chosen||[...choices.keys()].find(key=>choices.get(key).links.length);
  for(const [key,{button,links}] of choices){
   button.disabled=!links.length;
   button.setAttribute('aria-pressed',String(active===key));
   for(const link of links)link.hidden=key!==active;
  }
 };
 function create(key){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=key;
  button.disabled=true;
  button.setAttribute('aria-pressed','false');
  button.onclick=()=>{chosen=key;render();};
  choices.set(key,{button,links:[]});
 }
 for(const key of ['1080p','720p','4K'])create(key);
 group.append(choices.get('720p').button,choices.get('1080p').button,choices.get('4K').button);
 return {add(label,link){
  const key=choices.has(label)?label:'Otras';
  if(!choices.has(key)){
   create(key);
   group.append(choices.get(key).button);
  }
  choices.get(key).links.push(link);
  render();
 }};
}
export function installLocalAddons({item,info,episode,document=globalThis.document,fetch=globalThis.fetch}){
 const $=id=>document.getElementById(id),panel=$('local-addons');if(!panel){if(panel)panel.hidden=true;return {refresh(){},dispose(){}};}
 const status=$('addons-status'),results=$('addons-results');let generation=0,controller;
 async function json(path,options={}){const r=await fetch(path,options),data=await r.json();if(!r.ok)throw Error(data.error||'No se pudo consultar la fuente.');return data;}
 async function refresh(){const own=++generation;controller?.abort();controller=new AbortController();const signal=controller.signal,context=addonContext(info,episode()),selected=episode();results.replaceChildren();
  const quality=qualitySelector(document,$('quality-options'));
  if(!context){status.textContent='Sin correspondencia IMDb o sin episodio seleccionado.';return;}
  status.textContent='Buscando archivos disponibles…';let count=0,failed=0,locked=0;const pendingNames=new Set(),emptyNames=[],failedNames=[];const updateStatus=()=>{if(own!==generation)return;status.textContent=(count?count+' archivo(s) en total. Elige una calidad para ver sus opciones.':pendingNames.size?'Buscando archivos disponibles…':locked?'Activa tu cuenta para ver los archivos privados en este dispositivo.':failed?'No se pudo confirmar audio en español en todas las fuentes.':'Sin archivos con audio en español anunciado.')+(pendingNames.size?' Consultando '+[...pendingNames].join(', ')+'.':'')+(failed?' Sin respuesta: '+failedNames.join(', ')+'.':'')+(!pendingNames.size&&emptyNames.includes('LACartoons · Clásicos')?' LACartoons no ofreció archivos compatibles para este episodio.':'');};
  try{const {providers,local}=await json('/api/addons-local/status',{signal});if(own!==generation)return;
   if(local&&globalThis.location?.hostname==='127.0.0.1'&&location.port==='4173'){
     const settings=document.querySelector('.personal-addon-settings');
     if(settings)settings.hidden=false;
   }
   const enabled=providers.filter(p=>p.configured&&(!p.seriesOnly||context.kind==='series'));for(const p of enabled)if(!p.locked)pendingNames.add(p.name||p.id);updateStatus();await Promise.all(enabled.map(async provider=>{
    if(provider.locked){locked++;if(locked>1){updateStatus();return;}const link=document.createElement('a');link.className='file-link';link.href='/activar?return='+encodeURIComponent(location.pathname+location.search);link.textContent='🔒 Activar cuenta en este dispositivo';results.append(link);updateStatus();return;}
    try{const data=await json('/api/addons-local/links?'+new URLSearchParams({...context,provider:provider.id}),{signal});if(own!==generation)return;if(!data.sources.length)emptyNames.push(provider.name||provider.id);
     for(const row of data.sources){if(row.unsupported)continue;
      const language=spanishAudioLabel(row);
      if(!language)continue;
      const card=addonCard({...row,language},item,provider,selected);if(/\b(?:8k|4320p)\b/i.test(row.name+' '+row.title))continue;
      const link=document.createElement('a');link.className='file-link';const icon=document.createElement('span');icon.className='play-icon';icon.textContent='▶';const description=document.createElement('span'),title=document.createElement('strong'),note=document.createElement('small');title.textContent=card.title;note.textContent=card.note;description.append(title,note);link.append(icon,description);
      link.href='/reproductor?'+new URLSearchParams({...context,addon:provider.id,index:row.index,...(row.key?{variant:row.key}:{}),from:'ficha',clb:JSON.stringify(item),...(selected?{detailSeason:selected.season,detailEpisode:selected.episode}:{})});results.append(link);count++;quality?.add(card.quality,link);
     }
    }catch(e){if(own!==generation||e.name==='AbortError')return;failed++;failedNames.push(provider.name||provider.id);}finally{pendingNames.delete(provider.name||provider.id);updateStatus();}
   }));
   updateStatus();
  }catch(e){if(own===generation&&e.name!=='AbortError')status.textContent='No se pudieron consultar los archivos.';}
 }
 $('addons-save').onclick=async()=>{const input=$('addons-manifest'),button=$('addons-save'),note=$('addons-config-status');button.disabled=true;note.textContent='Comprobando manifest…';try{await json('/api/addons-local/config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:$('addons-config-provider').value,manifest:input.value})});note.textContent='Configuración local guardada.';void refresh();}catch(e){note.textContent=e.message;}finally{input.value='';button.disabled=false;}};
 return {refresh,dispose(){generation++;controller?.abort();}};
}
