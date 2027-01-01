import {newLibraryId,createLibrary} from '/mobile/library.mjs';
const $=id=>document.getElementById(id),status=$('access-status'),admin=document.body.dataset.access==='admin';let state,accounts=[];
const date=value=>new Date(value).toLocaleString('es-MX');
async function api(action,data){const r=await fetch('/api/access/'+action,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const value=await r.json();if(!r.ok)throw Error(value.error||'No se pudo completar la operación.');return value;}
async function run(button,fn){button.disabled=true;status.textContent='';try{await fn();}catch(e){status.textContent=e.message;}finally{button.disabled=false;}}
function row(target,item,text,account=false){
 const el=document.createElement('div');
 el.className='access-row';
 const name=document.createElement('span');
 name.textContent=item.label;
 const expiry=document.createElement('small');
 expiry.textContent=text;
 name.append(expiry);
 const actions=document.createElement('div');
 actions.className='access-actions';
 const revoke=document.createElement('button');
 revoke.textContent=account?'Revocar cuenta':target==='codes'?'Desactivar código':'Desvincular';
 revoke.onclick=()=>run(revoke,async()=>{await api('revoke',{id:item.id,account});await refresh();});
 actions.append(revoke);
 if(account){
  const remove=document.createElement('button');
  remove.className='access-delete';
  remove.textContent='Eliminar cuenta';
  remove.onclick=()=>{
   if(!confirm('¿Eliminar la cuenta «'+item.label+'»?\n'+text+'\n\nSe cerrarán sus sesiones y se invalidarán sus códigos. Esta acción es irreversible.'))return;
   run(remove,async()=>{
    revoke.disabled=true;
    try{
     await api('delete-account',{id:item.id});
     if($('generated').dataset.accountId===item.id){
      $('generated').hidden=true;
      $('generated-code').textContent='';
     }
     await refresh();
     status.textContent='Cuenta eliminada.';
    }finally{revoke.disabled=false;}
   });
  };
  actions.append(remove);
 }
 el.append(name,actions);
 $(target).append(el);
}
async function refresh(){state=await api('status');if(admin){$('login-panel').hidden=state.admin;$('admin-panel').hidden=!state.admin;$('setup-note').hidden=!state.setupRequired;$('login-title').textContent=state.setupRequired?'Crear acceso de administración':'Entrar a Administración';$('login-form').querySelector('button').textContent=state.setupRequired?'Crear contraseña':'Entrar';$('admin-password').autocomplete=state.setupRequired?'new-password':'current-password';
 if(state.admin){const lists=await api('list',{});accounts=lists.accounts||[];for(const id of ['devices','codes','accounts'])$(id).replaceChildren();const selected=$('account-select').value;$('account-select').replaceChildren(new Option('Crear una cuenta nueva',''));for(const a of accounts){$('account-select').append(new Option(a.label,a.id));row('accounts',a,`${a.activeDevices}/${a.maxDevices} dispositivos activos · ${a.activations||0} activaciones · `+(a.disabled?'Revocada':a.expires?'Vence '+date(a.expires):'Sin activar'),true);}$('account-select').value=accounts.some(a=>a.id===selected)?selected:'';
 for(const d of lists.devices)row('devices',d,`${accounts.find(a=>a.id===d.accountId)?.label||'Cuenta'} · ${d.platform||'web'} · Vence ${date(d.expires)}`);for(const c of lists.codes)row('codes',c,`${c.redemptions||0} activaciones · cupo ${c.maxDevices} · `+(c.used?'Canjeado':'Válido hasta '+date(c.expires)));if(!lists.devices.length)$('devices').textContent='Todavía no hay dispositivos autorizados.';if(!lists.codes.length)$('codes').textContent='Sin códigos vigentes.';}
 }else{$('activate-form').hidden=state.authorized;$('authorized-panel').hidden=!state.authorized;if(state.authorized){$('authorized-expiry').textContent='Acceso válido hasta '+date(state.expires);$('account-name').textContent=state.account?.label||'Mi cuenta';$('account-devices').textContent=`${state.account?.activeDevices||1} de ${state.account?.maxDevices||1} dispositivos vinculados. Mi lista y el progreso se sincronizan con esta cuenta.`;}}
}
if(admin){$('account-select').onchange=()=>{const a=accounts.find(a=>a.id===$('account-select').value);$('months').value=String(a?.months||1);if(a){$('code-label').value=a.label;$('max-devices').value=String(a.maxDevices);}};$('login-form').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{await api(state.setupRequired?'setup':'login',{password:$('admin-password').value});$('admin-password').value='';await refresh();});};$('create-form').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{const d=await api('create',{label:$('code-label').value,months:Number($("months").value),maxDevices:Number($('max-devices').value),...($('account-select').value?{accountId:$('account-select').value}:{})});$('generated').dataset.accountId=d.accountId;$('generated').hidden=false;$('generated-code').textContent=d.code;$('generated-expiry').textContent=`${d.maxDevices} dispositivos · ${d.months} mes(es) para un nuevo periodo · Activar el primero antes de ${date(d.expires)}`;await refresh();});};$('admin-logout').onclick=e=>run(e.target,async()=>{await api('logout',{admin:true});$('generated').hidden=true;$('generated-code').textContent='';await refresh();});}
else{const target=new URLSearchParams(location.search).get('return');try{const u=new URL(target||'/',location.origin);if(u.origin===location.origin&&['/','/ficha','/series','/anime','/documentales'].includes(u.pathname))$('continue-link').href=u.pathname+u.search;}catch{}$('activate-form').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{let deviceId;try{deviceId=localStorage.getItem('clb.device.id');if(!deviceId){deviceId=newLibraryId();localStorage.setItem('clb.device.id',deviceId);}}catch{deviceId=newLibraryId();}await api('redeem',{code:$('activation-code').value,label:$('device-label').value,deviceId,platform:'web'});$('activation-code').value='';window.dispatchEvent(new Event('clb-account-change'));const sync=await createLibrary().sync();await sync?.refresh();await refresh();});};$('device-logout').onclick=e=>run(e.target,async()=>{await api('logout',{});window.dispatchEvent(new Event('clb-account-change'));const sync=await createLibrary().sync();await sync?.refresh();await refresh();});$('import-library').onclick=e=>run(e.target,async()=>{const {createLibrary}=await import('/mobile/library.mjs');const sync=await createLibrary().sync();await sync.importLocal();status.textContent='Se importaron los datos locales a esta cuenta.';});}
refresh().catch(e=>{status.textContent=e.message;});
