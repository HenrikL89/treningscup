/* HSK Arena 4.7.0: UI reflects server permissions. SQL trigger is authoritative. */
let accessKnown=false, adminExpires=0, playerFrozen=true, adminSigningIn=false;
const adminActions=new Set(['balanced-draw','keeper-setup','add-player','edit-player','delete-player','all','none','count','draw','add-missing','rename-team','schedule','delete-schedule','reopen','restart-match','delete-session','new','export','spond','import-backup','share-cup']);
const gameActions=new Set(['toggle-clock','reset-clock','finish','event','score-edit','remove-event','edit-event']);
const adminForms=new Set(['keeper-setup-form','delete-session-form','spond-form','spond-apply','settings-form','player-form','team-form']);
function isAdmin(){return accessKnown&&adminExpires>Date.now();}
function mayPlay(){return accessKnown&&(isAdmin()||!playerFrozen);}
function resetAccess(){accessKnown=false;adminExpires=0;playerFrozen=true;}
async function readAccess(epoch=syncEpoch){
 let a=null;try{const {data,error}=await db.rpc('tc_access_v46');if(!error&&data&&typeof data.admin==='boolean'&&typeof data.locked==='boolean')a=data;}catch{}
 if(epoch!==syncEpoch)return;
 const before=[accessKnown,isAdmin(),playerFrozen];
 accessKnown=!!a;adminExpires=a?.admin?Date.parse(a.expires)||0:0;playerFrozen=a?.locked??true;
 if(ready&&(before[0]!==accessKnown||before[1]!==isAdmin()||before[2]!==playerFrozen)){if(!$('modal').hidden&&!adminSigningIn)closeDialog();render();}else if(ready)applyAccessUI();
}
function actionAllowed(act,m=match(active)){
 if(adminActions.has(act))return isAdmin();
 if(gameActions.has(act))return mayPlay()&&!!m&&(m.status!=='done'||['event','score-edit','remove-event','edit-event'].includes(act));
 return true;
}
function formAllowed(id){if(adminForms.has(id))return isAdmin();if(['event-form','score-form'].includes(id))return actionAllowed(id==='event-form'?'event':'score-edit');return true;}
function protectControl(el,allowed){if(!allowed){if(!el.disabled)el.dataset.accessDisabled='1';el.disabled=true;el.title='Låst av administrator';}else if(el.dataset.accessDisabled){el.disabled=false;delete el.dataset.accessDisabled;el.removeAttribute('title');}}
function applyAccessUI(){
 const b=$('admin-button'),info=$('access-info');if(!b||!info)return;
 b.hidden=!ready; b.disabled=busy||!online;b.textContent=isAdmin()?'🔓 Admin':'🔒 Admin';
 info.hidden=!ready;info.textContent=!accessKnown?'Sikkerhetsoppsett mangler eller er utilgjengelig · kun visning':isAdmin()?`Admin aktiv · ${Math.max(1,Math.ceil((adminExpires-Date.now())/60000))} min igjen`:playerFrozen?'🔒 Visningsmodus · all spillerredigering er låst':'🔒 Lag og oppsett låst · spillere kan registrere kamper';
 document.querySelectorAll('#main [data-act],#sheet [data-act]').forEach(el=>protectControl(el,actionAllowed(el.dataset.act)));
 document.querySelectorAll('#main [data-player],#main [data-move],#main [data-setting],#main [data-keeper-side]').forEach(el=>protectControl(el,isAdmin()));
 document.querySelectorAll('#main [data-keeper-internal],#main [data-keeper-loan]').forEach(el=>protectControl(el,mayPlay()));
 document.querySelectorAll('#sheet form').forEach(f=>{if(adminForms.has(f.id)||['event-form','score-form'].includes(f.id))f.querySelectorAll('input,select,textarea,button').forEach(el=>protectControl(el,formAllowed(f.id)));});
}
function denied(){toast(!accessKnown?'Sikkerhetsoppsettet er ikke aktivt. Kontakt admin.':'Denne endringen er låst. Bruk admininnlogging.');}
function adminPanel(){
 if(isAdmin()){
  showDialog('Administratormodus',`<div class="stack"><p>Du har administratortilgang i inntil 30 minutter etter innlogging.</p><p class="notice">${playerFrozen?'Spillerne kan bare se turneringen.':'Spillerne kan registrere og korrigere kamper. Lag, oppsett, omstart og arkiv er låst.'}</p><button class="btn primary full" id="admin-freeze">${playerFrozen?'Åpne kampregistrering for spillere':'Lås all spillerredigering'}</button><button class="btn full" id="admin-audit">Se endringslogg</button><button class="btn full ghost" id="admin-lock">Lås administratormodus</button></div>`);
  $('admin-freeze').onclick=async()=>{const next=!playerFrozen;if(!confirm(next?'Låse kampregistrering for alle spillere?':'Åpne kampregistrering for spillere?'))return;await adminCommand('tc_freeze_v46',{value:next});};
  $('admin-lock').onclick=()=>void adminCommand('tc_lock_admin_v46');
  $('admin-audit').onclick=()=>void showAudit();
 }else{
  showDialog('Administrator',`<div class="stack"><p class="muted">Bruk den separate adminbrukeren. Den vanlige spillerlenken gir aldri administratortilgang.</p>${!accessKnown?'<p class="notice">Databaseoppdateringen må være installert før administratortilgang fungerer.</p>':''}<form id="admin-form" class="stack"><label class="label">Admin e-post<input name="email" type="email" autocomplete="username" required></label><label class="label">Adminpassord<input name="password" type="password" autocomplete="current-password" required></label><button class="btn primary full">Lås opp admin</button></form><p class="notice">Admin låses automatisk 30 minutter etter innlogging.</p></div>`);
 }
}
async function adminCommand(name,args){
 if(!isAdmin()||busy||adminSigningIn)return denied();
 const epoch=syncEpoch;try{const {error}=await db.rpc(name,args||{});if(error)throw error;if(epoch!==syncEpoch)return;closeDialog();await readAccess(epoch);render();toast(name==='tc_lock_admin_v46'?'Administratormodus låst.':'Tilgang oppdatert for alle.');}catch{await readAccess(epoch);toast('Kunne ikke endre tilgang. Kontroller innloggingen.');}
}
async function showAudit(){
 if(!isAdmin())return denied();const epoch=syncEpoch;
 try{const {data,error}=await db.rpc('tc_audit_v46');if(error)throw error;if(epoch!==syncEpoch||!isAdmin())return;
 showDialog('Endringslogg',`<p class="notice">Siste 100 endringer etter oppdateringen. Fellesbrukeren identifiserer ikke enkeltspillere.</p><div class="stack">${(data||[]).map(x=>`<div class="panel"><b>${esc(x.description)}</b><small style="display:block">${esc(new Date(x.at).toLocaleString('nb-NO'))} · ${x.actor_role==='admin'?'Admin':'Fellesbruker'}${x.revision!=null?' · rev. '+esc(x.revision):''}</small>${x.details?.fields?.length?`<small style="display:block">Endret: ${esc(x.details.fields.map(k=>({matches:'Kamper',teams:'Lag',attendance:'Oppmøte',players:'Spillerstall',archives:'Historikk',keeperSetup:'Keepere',duration:'Kamplengde',count:'Antall lag',encounters:'Møter',date:'Dato',name:'Navn'}[k]||k)).join(', '))}</small>`:''}</div>`).join('')||'<p>Ingen endringer registrert ennå.</p>'}</div>`);
 }catch{toast('Kunne ikke hente endringsloggen.');}
}
async function adminSignIn(f){
 if(adminSigningIn||busy||!online)return;adminSigningIn=true;const b=f.querySelector('button');b.disabled=true;
 try{const {data,error}=await db.auth.signInWithPassword({email:f.elements.email.value.trim(),password:f.elements.password.value});f.elements.password.value='';if(error||!data?.user)throw error||Error('Ingen bruker');clearInvitation();await connect(data.user);if(!isAdmin())toast('Innlogget, men brukeren har ikke aktiv administratortilgang.',true);else toast('Admin aktiv i 30 minutter.',true);}
 catch{toast('Admininnlogging mislyktes. Kontroller e-post og passord.',true);}finally{adminSigningIn=false;b.disabled=false;}
}
// Local expiry is only a UI convenience; the server independently enforces expiry.
setInterval(()=>{if(adminExpires&&adminExpires<=Date.now()){adminExpires=0;if(ready){closeDialog();render();toast('Administratormodus er automatisk låst.');}}else if(ready&&isAdmin())applyAccessUI();},1000);
