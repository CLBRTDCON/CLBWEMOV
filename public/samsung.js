(function(){
'use strict';
var $=function(id){return document.getElementById(id);};
var main=document.querySelector('main'), content=$('content'), tools=$('tools'), video=$('video');
var section='movie', page=0, back=[], account=null, library={favorites:[],history:[]}, revision=0;
var sections={movie:'Películas',series:'Series',anime:'Anime',documentary:'Documentales',kids:'Kids',tv:'TV en vivo',favorites:'Mi lista',history:'Continuar viendo',account:'Mi cuenta'};
function note(text){$('status').textContent=text;}
function button(parent,label,action,cls){
 var b=document.createElement('button');
 b.textContent=label;b.className=cls||'';b.onclick=action;parent.appendChild(b);return b;
}
function request(path,data,done,fail){
 var xhr=new XMLHttpRequest(), current=page;
 xhr.open(data?'POST':'GET',path);xhr.timeout=40000;
 if(data)xhr.setRequestHeader('Content-Type','application/json');
 xhr.onload=function(){
  if(current!==page&&path!=='/api/access/status'&&!(path==='/api/library'&&data))return;
  var json;
  try{json=JSON.parse(xhr.responseText);}catch(e){json={};}
  if(xhr.status>=200&&xhr.status<300)done(json);
  else (fail||note)(json.error||'No se pudo cargar. Vuelve a intentarlo.');
 };
 xhr.onerror=xhr.ontimeout=function(){if(current===page)(fail||note)('Error de conexión. Vuelve a intentarlo.');};
 xhr.send(data?JSON.stringify(data):null);
}
function reset(title){
 page++;main.scrollTop=0;tools.textContent=content.textContent='';$('heading').textContent=title;note('Cargando…');
}
function push(fn){
 var selected=document.activeElement,top=main.scrollTop;
 back.push(function(){selected.focus();main.scrollTop=top;});
 var nodes=[tools,content].map(function(el){var f=document.createDocumentFragment();while(el.firstChild)f.appendChild(el.firstChild);return f;});
 var title=$('heading').textContent,status=$('status').textContent;
 back.push(function(){reset(title);tools.appendChild(nodes[0]);content.appendChild(nodes[1]);note(status);});
 fn();
 var first=tools.querySelector('button,input')||content.querySelector('button');if(first)first.focus();
}
function goBack(){
 if(!$('player').hidden){stop();return;}
 if(back.length){back.pop()();back.pop()();}
 else $('menu').querySelector('.active').focus();
}
function row(label,fn){return button(content,label,fn,'row');}
function open(key){
 stop();back=[];section=key;
 Array.prototype.forEach.call($('menu').children,function(b){b.className=b.dataset.key===key?'active':'';});
 reset(sections[key]);
 if(key==='account'){access();return;}
 if(key==='favorites'||key==='history'){
  if(!account){access();return;}
  refreshLibrary(function(){cards(library[key].filter(function(r){return key!=='history'||!r.completed;}).map(function(r){return r.item;}));});
  return;
 }
 var input=document.createElement('input');input.placeholder='Buscar en '+sections[key];input.type='search';input.maxLength=80;tools.appendChild(input);
 var search=button(tools,'Buscar',function(){load(input.value.trim(),0);});
 input.onkeydown=function(e){if(e.keyCode===13)search.click();};
 load('',0);
}
function load(q,skip){
 page++;content.textContent='';note('Cargando…');
 var popular=skip==='popular';if(popular)skip=0;
 var params='skip='+skip+'&year=all&q='+encodeURIComponent(q);
 var path={movie:'/api/catalog?kind=search&',series:'/api/series/catalog?platform=internet&',anime:'/api/anime/catalog?source=anilist&',kids:'/api/kids/catalog?kind=all&',documentary:'/api/documentaries/catalog?source=all&',tv:'/api/tv/catalog?country=MX&category=all&'}[section]+params;
 if(popular&&section==='movie')path='/api/catalog?kind=popular&year=all&skip=0';
 if(!popular&&!q&&['movie','series','anime'].indexOf(section)>=0)path='/api/platform-catalog?kind='+section+'&platform=releases&sort=recent&skip='+skip;
 request(path,null,function(d){
  var items=d.items||d.movies||d.series||d.channels||[];
  if(d.sections)items=[].concat.apply([],d.sections.map(function(s){return s.items;}));
  if(['movie','series','anime'].indexOf(section)>=0&&items.length){
   available(items,0,function(){if(d.hasMore&&d.nextSkip>skip)row('Siguiente página',function(){load(q,d.nextSkip);});});
   return;
  }
  cards(items);
  if(!popular&&!items.length&&!q&&['movie','series','anime'].indexOf(section)>=0){
   row('Ver catálogo',function(){load('','popular');});return;
  }
  if(d.hasMore&&d.nextSkip>skip)row('Más títulos',function(){load(q,d.nextSkip);});
  if(skip)row('Volver al inicio del catálogo',function(){load(q,0);});
 },function(msg){note(msg);row('Reintentar',function(){load(q,skip);});});
}
function available(items,start,finish){
 var limit=Math.min(items.length,start+18),shown=0;
 content.textContent='';main.scrollTop=0;note('Comprobando disponibilidad…');
 function batch(offset){
  if(offset>=limit){
   note(shown?'':'Sin títulos confirmados en este grupo.');
   if(limit<items.length)row('Más títulos',function(){available(items,limit,finish);});
   else finish();
   if(start)row('Anteriores',function(){available(items,start-18,finish);});
   return;
  }
  var group=items.slice(offset,Math.min(limit,offset+6));
  var ids=group.map(function(item){return {kind:item.kind||section,id:item.id,imdbId:item.imdbId};});
  request('/api/availability/check',{items:ids},function(d){
   var results=group.filter(function(item,n){return d.results[n]&&d.results[n].state==='available';});
   shown+=results.length;
   if(results.length)cards(results);
   batch(offset+group.length);
  },function(msg){note(msg);row('Reintentar',function(){available(items,start,finish);});});
 }
 batch(start);
}
function cards(items){
 note(items.length?'':'Sin resultados.');
 items.forEach(function(item){
  item.section=item.section||section;
  item.kind=item.kind||section;
  if(section==='tv'){row(item.name,function(){push(function(){channel(item);});});return;}
  var b=button(content,'',function(){push(function(){detail(item);});},'card');
  var img=document.createElement('img');img.alt='';if(item.posterUrl||item.poster)img.src=item.posterUrl||item.poster;
  img.onerror=function(){img.style.visibility='hidden';};
  b.appendChild(img);var label=document.createElement('span');label.textContent=item.name;b.appendChild(label);
 });
}
function refreshLibrary(done){
 request('/api/library',null,function(d){library=d.snapshot;revision=d.revision;if(done)done();});
}
function save(group,action,record){
 var id='xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){var r=Math.random()*16|0;return (c==='x'?r:r&3|8).toString(16);});
 request('/api/library',{revision:revision,operations:[{id:id,group:group,action:action,record:record,at:Date.now()}]},function(d){revision=d.revision;refreshLibrary();});
}
function access(){
 reset('Mi cuenta');note('');
 if(account){
  note(account.label||'Cuenta activa');
  row('Cerrar sesión',function(){request('/api/access/logout',{},function(){account=null;library={favorites:[],history:[]};open('account');});});
 }else{
  var code=document.createElement('input');code.placeholder='Código de activación';code.maxLength=11;tools.appendChild(code);
  button(tools,'Activar',function(){request('/api/access/redeem',{code:code.value,label:'Samsung TV',platform:'tv'},function(){location.reload();});});
  note('Introduce tu código de CLB con el teclado de la TV.');
 }
}
function detail(item){
 reset(item.name);
 button(tools,'Atrás',goBack);
 if(!account){row('Activar mi cuenta',function(){open('account');});note('Activa tu cuenta para consultar archivos.');return;}
 var saved=library.favorites.some(function(r){return r.item.id===item.id;});
 var fav=button(tools,saved?'Quitar de Mi lista':'+ Mi lista',function(){
  save('favorites',saved?'remove':'set',{item:item});saved=!saved;fav.textContent=saved?'Quitar de Mi lista':'+ Mi lista';
 });
 var id=encodeURIComponent(item.imdbId||item.id);
 var path=item.kind==='anime'?'/api/anime/detail?id='+encodeURIComponent(item.id):item.section==='kids'?'/api/kids/detail?kind='+item.kind+'&id='+id:item.kind==='movie'?'/api/ficha/title?kind=movie&id='+id:'/api/series/detail?id='+id;
 request(path,null,function(info){
  if(info.imdbId)item.imdbId=info.imdbId;
  if(info.playbackType==='movie'||item.kind==='movie'){files(item,null);return;}
  var episodes=(info.episodes||[]).filter(function(e){return !e.upcoming&&!e.locked;});
  note(episodes.length?'Selecciona un episodio':'Sin episodios disponibles.');
  episodes.forEach(function(ep){
   row('T'+ep.season+' · E'+ep.episode+'   '+ep.name,function(){push(function(){reset(item.name+' · T'+ep.season+' E'+ep.episode);button(tools,'Episodios',goBack);files(item,ep);});});
  });
 },function(msg){if(item.kind==='movie')files(item,null);else note(msg);});
}
function playableUrl(result){
 if(typeof result.url!=='string')return false;
 if(result.localRelay===true)return /^\/api\/addons-local\/(?:media|deepflix-media|latadd-media)\?/.test(result.url);
 if(result.localRelay!==false)return false;
 var link=document.createElement('a');
 link.href=result.url;
 if(link.protocol!=='https:'||link.username||link.password||link.port||link.hash)return false;
 return (video.getAttribute('data-cdns')||'').split(' ').some(function(domain){
  return domain&&link.hostname.endsWith('.'+domain);
 });
}
function files(item,ep){
 var id=ep&&ep.imdbId||item.imdbId||item.id;
 if(!/^tt[0-9]{5,12}$/.test(id)){note('Este título no tiene identificador compatible.');return;}
 var query='kind='+(ep?'series':'movie')+'&id='+id+(ep?'&season='+(ep.sourceSeason||ep.season)+'&episode='+(ep.sourceEpisode||ep.episode):'');
 request('/api/addons-local/status',null,function(d){
  var providers=d.providers.filter(function(p){return p.configured&&!p.locked&&p.id!=='latadd'&&(!p.seriesOnly||ep);});
  var remaining=providers.length,count=0,errors=0;
  function finish(){remaining--;if(remaining<=0)note(errors&&!count?'No se completó la consulta. Regresa y vuelve a intentarlo.':count?'Elige un archivo con audio en español.':'No hay archivos con audio en español disponibles.');}
  if(!remaining)finish();
  providers.forEach(function(p){
   var url=query+'&provider='+encodeURIComponent(p.id);
   request('/api/addons-local/links?'+url,null,function(data){
    data.sources.forEach(function(file){
     var raw=[file.language,file.title,file.name].join(' '),audio=raw.split(/\b(?:subs?|subt[ií]tulos?|subtitulado|cc|vost)\b|💬|📝/i)[0];
     if(file.unsupported||!/\b(?:latino|latam|castellano|spanish|spa|esp|es[-_](?:mx|es|419))\b|español/i.test(audio))return;
     var quality=raw.match(/\b(?:4k|2160p|1080p|720p|480p)\b/i),size=raw.match(/[0-9.,]+\s*(?:GB|MB)/i);
     count++;
     row((quality?quality[0]:'Calidad sin indicar')+' · '+(/latino|latam/i.test(audio)?'Latino':'Español')+(size?' · '+size[0]:''),function(){
      note('Preparando vídeo…');
      request('/api/addons-local/resolve?'+url+'&index='+file.index+(file.key?'&variant='+encodeURIComponent(file.key):''),null,function(result){
       if(!playableUrl(result)){note('CLB no recibió una dirección de vídeo admitida.');return;}
       play(result.url,{format:result.ext,item:item,episode:ep,provider:p.id,variantKey:file.key,evidence:'file',streamIndex:file.index});
      });
     });
    });finish();
   },function(){errors++;finish();});
  });
 });
}
function channel(item){
 reset(item.name);button(tools,'Atrás',goBack);
 request('/api/tv/channel?id='+encodeURIComponent(item.id),null,function(d){
  note('Selecciona una señal.');
  d.streams.forEach(function(s){row(s.title+' · '+s.quality,function(){play(s.url,null);});});
 });
}
var record,previous,timer,lastSave=0;
function play(url,entry){
 previous=document.activeElement;record=entry;lastSave=0;
 $('player').hidden=false;note('');
 video.src=url;
 video.onloadedmetadata=function(){
  if(!entry)return;
  var old=library.history.filter(function(r){return r.item.id===entry.item.id&&r.variantKey===entry.variantKey&&(!entry.episode||r.episode&&r.episode.season===entry.episode.season&&r.episode.episode===entry.episode.episode)&&!r.completed;})[0];
  if(old&&old.position<video.duration)video.currentTime=old.position;
 };
 var pending=video.play();if(pending)pending.catch(function(error){
  if(!$('player').hidden&&error.name!=='AbortError')failed(error.name==='NotAllowedError'?'Pulsa Reproducir para iniciar el vídeo.':'');
 });
 showControls();
}
function failed(message){
 var code=video.error&&video.error.code;
 var format=record&&record.format?(' ('+record.format.toUpperCase()+')'):'';
 if(!message&&code===2)message='Se interrumpió la conexión con el vídeo. Vuelve a abrir el archivo.';
 if(!message&&code===3)message='La TV no pudo decodificar el vídeo o el audio'+format+'.';
 if(!message&&code===4)message='El navegador no pudo abrir este archivo'+format+'. Prueba otro enlace.';
 if(message&&message.indexOf('Pulsa Reproducir')===0){toggle.textContent='Reproducir';showControls();return;}
 stop();note(message||'No se pudo iniciar el vídeo. Prueba otro enlace.');
}
video.onerror=function(){if(!$('player').hidden)failed();};
function progress(done){
 if(!record||!isFinite(video.duration)||!video.currentTime)return;
 record.position=video.currentTime;record.duration=video.duration;record.completed=done;
 save('history','set',record);
}
function stop(){
 if($('player').hidden)return;
 progress(video.ended);record=null;clearTimeout(timer);$('player').hidden=true;
 video.pause();video.removeAttribute('src');video.load();if(previous)previous.focus();
}
function clock(s){return isFinite(s)?Math.floor(s/60)+':'+('0'+Math.floor(s%60)).slice(-2):'—';}
video.ontimeupdate=function(){
 $('time').textContent=clock(video.currentTime)+' / '+clock(video.duration);
 $('bar').value=video.duration?video.currentTime/video.duration:0;
 if(Date.now()-lastSave>30000&&video.currentTime>5){lastSave=Date.now();progress(false);}
};
video.onended=stop;
function showControls(){
 $('controls').hidden=false;clearTimeout(timer);
 if(!$('buttons').contains(document.activeElement))toggle.focus();
 timer=setTimeout(function(){if(!video.paused)$('controls').hidden=true;},5000);
}
function seek(delta){if(isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+delta));showControls();}
button($('buttons'),'−30 s',function(){seek(-30);});
var toggle=button($('buttons'),'Pausar',function(){if(video.paused){var pending=video.play();if(pending)pending.catch(function(){if(!$('player').hidden)failed();});}else video.pause();showControls();});
video.onpause=function(){toggle.textContent='Reproducir';};video.onplay=function(){toggle.textContent='Pausar';};
button($('buttons'),'+30 s',function(){seek(30);});
button($('buttons'),'Volver',stop);
video.onclick=showControls;
document.onkeydown=function(e){
 var key=e.keyCode;
 if([8,27,10009,461].indexOf(key)>=0&&document.activeElement.tagName!=='INPUT'){e.preventDefault();goBack();return;}
 if(!$('player').hidden){
  if(key===13&&$('controls').hidden){e.preventDefault();showControls();return;}
  if(key===32||key===10252){e.preventDefault();toggle.click();return;}
  if(key===37||key===39){
   e.preventDefault();
   if($('controls').hidden)seek(key===37?-30:30);
   else{
    var next=key===37?document.activeElement.previousElementSibling:document.activeElement.nextElementSibling;
    if(next)next.focus();
    showControls();
   }
   return;
  }
  showControls();return;
 }
 if(key<37||key>40||document.activeElement.tagName==='INPUT'&&key<39)return;
 e.preventDefault();
 var current=document.activeElement.getBoundingClientRect(),best=null,score=Infinity;
 Array.prototype.forEach.call(document.querySelectorAll('nav button,main button,main input'),function(b){
  var r=b.getBoundingClientRect(),dx=r.left+r.width/2-current.left-current.width/2,dy=r.top+r.height/2-current.top-current.height/2;
  var forward=key===37?-dx:key===39?dx:key===38?-dy:dy,cross=Math.abs(key<39?dy:dx);
  if(forward>1&&forward+cross*3<score){best=b;score=forward+cross*3;}
 });
 if(best)best.focus();
};
Object.keys(sections).forEach(function(key){button($('menu'),sections[key],function(){open(key);}).dataset.key=key;});
$('menu').firstChild.focus();open('movie');
request('/api/access/status',null,function(d){account=d.authorized?d.account:null;if(account){if(section==='account'||section==='favorites'||section==='history')open(section);else refreshLibrary();}},function(){});
}());
