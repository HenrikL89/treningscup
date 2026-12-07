/* Shared-state sync: optimistic compare-and-swap, never last-writer-wins. */
const clone = x => JSON.parse(JSON.stringify(x));
function equal(a,b){ if(a===b)return true; if(!a||!b||typeof a!=='object'||typeof b!=='object')return false; if(Array.isArray(a)!==Array.isArray(b))return false; const ka=Object.keys(a),kb=Object.keys(b);return ka.length===kb.length&&ka.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k])); }
function mergeIndependent(base, mine, remote){
  if(equal(base,remote))return mine;
  // Match-only changes can merge when they affect different matches.
  const rest=x=>{const {matches,...r}=x;return r;};
  if(!equal(rest(base),rest(mine))||!equal(rest(base),rest(remote)))return null;
  if(!equal(base.matches.map(m=>m.id),mine.matches.map(m=>m.id))||!equal(base.matches.map(m=>m.id),remote.matches.map(m=>m.id)))return null;
  const next=clone(remote);for(let i=0;i<base.matches.length;i++){
    if(equal(base.matches[i],mine.matches[i]))continue;
    if(!equal(base.matches[i],remote.matches[i]))return null;
    next.matches[i]=clone(mine.matches[i]);
  }
  if(next.matches.filter(m=>m.startedAt).length>1)return null;
  return next;
}
const normalizedName = x => String(x).normalize('NFKC').toLocaleLowerCase('nb').replace(/\s+/g,' ').trim();
function matchAccepted(text,players){const byName=new Map(players.map(p=>[normalizedName(p.name),p]));const ids=new Set(),unmatched=[];for(const raw of text.split(/\r?\n/)){const line=raw.trim();if(!line)continue;const p=byName.get(normalizedName(line));if(p)ids.add(p.id);else unmatched.push(line);}return {ids:[...ids],unmatched};}
let db=null, remoteRow=null, pendingRow=null, busy=false, ready=false, online=false, channel=null, currentUser=null, syncEpoch=0;
function status(message){$('live-status').textContent=message;}
function lock(on){$('main').inert=on;$('nav').inert=on;$('settings-button').disabled=on;$('sheet').inert=on;}
function gate(message,login=false){ready=false;online=false;lock(true);$('live-gate').hidden=false;$('gate-message').textContent=message;$('login-form').hidden=!login;$('main').hidden=true;$('nav').parentElement.hidden=true;$('signout').hidden=!currentUser;status('Ikke tilkoblet');}
function showApp(){ready=true;$('live-gate').hidden=true;$('main').hidden=false;$('nav').parentElement.hidden=false;$('signout').hidden=false;lock(busy||!online);render();}
function adopt(row){if(!row||!validBackup(row.state))throw Error('Ugyldige data i databasen.');if(remoteRow&&row.rev<remoteRow.rev)return;remoteRow=clone(row);S=clone(row.state);if(active&&!match(active))active=null;if(ready)render();}
function receive(row){if(!row||remoteRow&&row.rev<=remoteRow.rev)return;if(busy||!$('modal').hidden){if(!pendingRow||row.rev>pendingRow.rev)pendingRow=row;return;}adopt(row);}
function flushRemote(){if(!busy&&$('modal').hidden&&pendingRow){const r=pendingRow;pendingRow=null;receive(r);}}
async function fetchRow(){const {data,error}=await db.from('tc_state').select('id,rev,state').eq('id',1).single();if(error)throw error;return data;}
async function refresh(){if(!ready||busy)return;const epoch=syncEpoch;try{const r=await fetchRow();if(epoch!==syncEpoch||!ready)return;receive(r);online=true;lock(busy);if(!busy)status('● Live · tilkoblet');}catch(e){if(epoch!==syncEpoch||!ready)return;online=false;lock(true);if(!busy)status('Frakoblet · lesemodus');}}
async function saveShared(){
  if(!ready||!online||busy||!remoteRow){if(remoteRow)S=clone(remoteRow.state);toast('Ikke lagret – tilkoblingen er utilgjengelig.');return;}
  const base=clone(remoteRow), mine=clone(S), epoch=syncEpoch;busy=true;lock(true);status('Lagrer…');
  try{let candidate=mine,rev=base.rev;for(let n=0;n<4;n++){
    const {data,error}=await db.from('tc_state').update({state:candidate,rev:rev+1}).eq('id',1).eq('rev',rev).select('id,rev,state');if(error)throw error;
    if(epoch!==syncEpoch)return;
    if(data?.length===1){adopt(data[0]);status('● Live · lagret');toast('Lagret for alle.',true);return;}
    const latest=await fetchRow();if(epoch!==syncEpoch)return;candidate=mergeIndependent(base.state,mine,latest.state);if(!candidate){adopt(latest);status('● Live · konflikt');toast('Ikke lagret: en annen endret samme turnering/kamp. Prøv på nytt.',true);return;}rev=latest.rev;
  }throw Error('For mange samtidige endringer');}catch(e){if(epoch!==syncEpoch)return;try{const latest=await fetchRow();if(epoch!==syncEpoch)return;adopt(latest);}catch{if(epoch!==syncEpoch)return;adopt(base);online=false;}status(online?'● Live · sjekk resultat':'Frakoblet · lesemodus');toast('Kunne ikke bekrefte lagring. Sjekk resultatet før du prøver igjen.',true);}finally{if(epoch===syncEpoch){busy=false;lock(!online);flushRemote();if(ready)render();}}
}
async function connect(user){const epoch=++syncEpoch;if(channel){await db.removeChannel(channel);channel=null;}if(epoch!==syncEpoch)return;currentUser=user;remoteRow=null;pendingRow=null;busy=false;S=empty();$('main').innerHTML='';$('sheet').innerHTML='';closeDialog();if(!user){gate('Logg inn med en konto som er opprettet for fotballgruppen.',true);return;}gate('Henter felles turnering…');try{const r=await fetchRow();if(epoch!==syncEpoch)return;adopt(r);online=true;showApp();status('● Live · tilkoblet');channel=db.channel('treningscup-state').on('postgres_changes',{event:'UPDATE',schema:'public',table:'tc_state',filter:'id=eq.1'},p=>{if(epoch===syncEpoch)receive(p.new);}).subscribe(state=>{if(epoch===syncEpoch&&state==='SUBSCRIBED')refresh();});}catch(e){if(epoch===syncEpoch)gate('Ingen tilgang til turneringen. Kontakt administrator, eller sjekk databaseoppsettet.');}}
async function bootLive(){const c=window.TC_CONFIG;if(!c?.url||!c?.key){gate('Nettsiden er klar, men databasen må kobles til. Følg LES-MEG.txt i pakken.');return;}if(!window.supabase){gate('Kunne ikke laste databasebiblioteket. Sjekk internett og last siden på nytt.');return;}try{db=window.supabase.createClient(c.url,c.key);$('login-form').addEventListener('submit',async e=>{e.preventDefault();const f=e.target,b=f.querySelector('button');b.disabled=true;const {error}=await db.auth.signInWithPassword({email:f.elements.email.value.trim(),password:f.elements.password.value});b.disabled=false;if(error){$('gate-message').textContent='Innlogging mislyktes. Kontroller e-post og passord.';}else f.elements.password.value='';});$('signout').addEventListener('click',async()=>{const {error}=await db.auth.signOut();if(error)toast('Kunne ikke logge ut. Prøv igjen.');});const {data,error}=await db.auth.getSession();if(error)throw error;await connect(data.session?.user||null);db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(event==='SIGNED_IN'&&session?.user.id!==currentUser?.id))setTimeout(()=>connect(session?.user||null),0);});setInterval(refresh,10000);window.addEventListener('online',refresh);window.addEventListener('offline',()=>{online=false;lock(true);status('Frakoblet · lesemodus');});document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});}catch(e){gate('Kunne ikke koble til databasen. Kontroller konfigurasjonen.');}}
function spondDialog(){showDialog('Påmeldte fra Spond',`<p class="muted">Kopier bare navnene under «Godtatt» i arrangementet. Lim inn ett fullt navn per linje (ikke hele deltakerlisten).</p><form id="spond-form" class="stack" style="margin-top:12px"><textarea name="names" rows="9" required placeholder="Fornavn Etternavn" style="width:100%;background:#101d17;color:var(--text);padding:10px;font:inherit;border-radius:10px"></textarea><button class="btn primary full" type="submit">Finn spillere</button></form>`);}
function spondPreview(text){const found=matchAccepted(text,S.players);showDialog('Kontroller påmeldte',`<p>${found.ids.length} spillere gjenkjent. ${found.unmatched.length} linjer ikke gjenkjent.</p><div class="panel" style="max-height:220px;overflow:auto">${found.ids.map(id=>`<div>${esc(pName(id))}</div>`).join('')||'Ingen treff.'}</div>${found.unmatched.length?`<p class="notice">Ikke gjenkjent: ${found.unmatched.map(esc).join(', ')}</p>`:''}<p class="notice">Dette erstatter dagens oppmøte. Kontroller listen før du lagrer.</p><form id="spond-apply" class="stack"><input type="hidden" name="ids" value="${esc(JSON.stringify(found.ids))}"><button class="btn primary full" ${found.ids.length?'':'disabled'}>Bruk ${found.ids.length} spillere</button></form>`);}
