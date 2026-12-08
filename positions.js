/* Role-aware draw. Positions live in the existing authenticated player records. */
const TCPositions=(()=>{
 const names=['Keeper','Stopper','Bekk','Midtbane','Kant','Spiss'];
 const groups=['Keeper','Forsvar','Midtbane','Angrep'];
 const group=p=>p==='Keeper'?0:['Stopper','Bekk'].includes(p)?1:p==='Midtbane'?2:['Kant','Spiss'].includes(p)?3:-1;
 const clean=a=>Array.isArray(a)?[...new Set(a.filter(p=>names.includes(p)))]:[];
 function read(p){const primary=clean(p?.positions?.primary);return {primary,secondary:clean(p?.positions?.secondary).filter(x=>!primary.includes(x))};}
 function label(p){const v=read(p);return v.primary.join(' / ')||'Ikke angitt';}
 function valid(v){return v===undefined||!!v&&['primary','secondary'].every(k=>Array.isArray(v[k])&&v[k].every(p=>names.includes(p)));}
 function roleOptions(p){const v=read(p),a=[0,0,0,0];for(const x of v.secondary)a[group(x)]=1;for(const x of v.primary)a[group(x)]=2;return a;}
 const bits=Array.from({length:16},(_,x)=>x.toString(2).replace(/0/g,'').length);
 // Assign distinct players to distinct role groups. A versatile player cannot cover two gaps at once.
 function coverage(players){let dp=Array(16).fill(-1);dp[0]=0;for(const p of players){const next=dp.slice(),a=p.roles||roleOptions(p);for(let m=0;m<16;m++)if(dp[m]>=0)for(let i=0;i<4;i++)if(a[i]&&!(m&(1<<i)))next[m|(1<<i)]=Math.max(next[m|(1<<i)],dp[m]+(a[i]===2?1:0));dp=next;}
 let best=0;for(let m=1;m<16;m++)if(dp[m]>=0&&((m&1)>(best&1)||((m&1)===(best&1)&&(bits[m]>bits[best]||bits[m]===bits[best]&&dp[m]>dp[best]))))best=m;
 return {mask:best,keeper:best&1,field:bits[best&14],primary:dp[best],groups:groups.filter((_,i)=>best&(1<<i))};}
 function compare(a,b){for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>1e-8)return a[i]-b[i];return 0;}
 function rated(players,history,requireKeeper=true){const map=new Map(history.map(p=>[p.id,p]));return players.map(p=>{const h=map.get(p.id);return {...p,roles:roleOptions(p).map((r,i)=>i===0&&!requireKeeper?0:r),r:((h?.total||0)+2)/((h?.sessions||0)+2)};});}
 function balance(players,count,history,random=Math.random,requireKeeper=true){
  if(!Number.isInteger(count)||count<2||count>4||players.length<count)throw Error('Ugyldig lagtrekning');
  const pool=rated(players,history,requireKeeper),cap=Array.from({length:count},(_,i)=>Math.floor(pool.length/count)+(i<pool.length%count?1:0));
  const scarcity=groups.map((_,i)=>pool.filter(p=>p.roles[i]).length||1),average=pool.reduce((n,p)=>n+p.r,0)/pool.length;
  const cache=new Map();function metrics(list){const key=list.map(p=>p.id).sort().join('|');if(cache.has(key))return cache.get(key);const c=coverage(list),sum=list.reduce((n,p)=>n+p.r,0);const roleCounts=groups.map((_,i)=>list.reduce((n,p)=>n+(p.roles[i]===2?1/Math.max(1,p.roles.filter(x=>x===2).length):0),0));const v={...c,sum,roleCounts};if(cache.size<50000)cache.set(key,v);return v;}
  function score(bins){let keep=0,gaps=0,field=0,prim=0,imbalance=0,roleSpread=0,keepSpread=0;for(let i=0;i<count;i++){const b=bins[i],m=metrics(b),n=b.length;keep+=m.keeper;const target=Math.min(3,Math.max(0,cap[i]-m.keeper));gaps+=(target-m.field)**2;field+=m.field;prim+=m.primary;keepSpread+=b.filter(p=>p.roles[0]).length**2;roleSpread+=m.roleCounts.slice(1).reduce((a,x)=>a+x*x,0)/cap[i];imbalance+=(m.sum-average*n)**2/Math.max(1,n);}
   return [-keep,keepSpread,gaps,-field,-prim,roleSpread+imbalance/Math.max(1,average*average)];}
  let best=null,bestScore=null;
  for(let attempt=0;attempt<5;attempt++){
   const bins=cap.map(()=>[]);const order=pool.map(p=>({p,t:random()})).sort((a,b)=>Number(!!b.p.roles[0])-Number(!!a.p.roles[0])|| (attempt===0?(Math.min(...a.p.roles.map((x,i)=>x?scarcity[i]:1e6))-Math.min(...b.p.roles.map((x,i)=>x?scarcity[i]:1e6))||b.p.r-a.p.r):0)||a.t-b.t);
   for(const {p} of order){let pick=-1,bestLocal=null;for(let i=0;i<count;i++){if(bins[i].length>=cap[i])continue;bins[i].push(p);const s=score(bins);bins[i].pop();if(bestLocal===null||compare(s,bestLocal)<0){pick=i;bestLocal=s;}}bins[pick].push(p);}
   let now=score(bins);for(let pass=0;pass<6;pass++){let change=null,nextScore=now;for(let i=0;i<count;i++)for(let j=i+1;j<count;j++)for(let a=0;a<bins[i].length;a++)for(let b=0;b<bins[j].length;b++){
    [bins[i][a],bins[j][b]]=[bins[j][b],bins[i][a]];const s=score(bins);[bins[i][a],bins[j][b]]=[bins[j][b],bins[i][a]];if(compare(s,nextScore)<0){nextScore=s;change=[i,j,a,b];}}
    if(!change)break;const [i,j,a,b]=change;[bins[i][a],bins[j][b]]=[bins[j][b],bins[i][a]];now=nextScore;}
   if(bestScore===null||compare(now,bestScore)<0){best=bins.map(b=>b.slice());bestScore=now;}
  }
  return best.map((b,id)=>({id,players:b.map(p=>p.id)}));
 }
 // Late arrivals: preserve teams and matches; prefer teams with fewer players, then fill missing roles.
 function addMissing(teams,players,missing,history,requireKeeper=true){const pool=rated(players,history,requireKeeper),byId=new Map(pool.map(p=>[p.id,p]));const bins=teams.map(t=>({id:t.id,players:t.players.slice()}));const list=b=>b.players.map(id=>byId.get(id)).filter(Boolean);for(const p of missing.map(p=>byId.get(p.id)).filter(Boolean).sort((a,b)=>Number(!!b.roles[0])-Number(!!a.roles[0]))){const choices=bins.map(b=>{const ps=list(b),old=coverage(ps),next=coverage([...ps,p]);return {b,s:[b.players.length,-(next.keeper-old.keeper),-(next.field-old.field),-(next.primary-old.primary),ps.reduce((n,p)=>n+p.r,0)]};}).sort((a,b)=>compare(a.s,b.s));choices[0].b.players.push(p.id);}return bins;}
 return {names,groups,read,label,valid,coverage,balance,addMissing};
})();
if(typeof module!=='undefined')module.exports=TCPositions;

function positionFields(p){const v=TCPositions.read(p);return `<fieldset class="position-fields"><legend>Hovedposisjon (velg én eller flere)</legend><div class="position-options">${TCPositions.names.map(n=>`<label><input type="checkbox" name="position-primary" value="${n}" ${v.primary.includes(n)?'checked':''}>${n}</label>`).join('')}</div></fieldset><fieldset class="position-fields"><legend>Kan også brukes som</legend><div class="position-options">${TCPositions.names.map(n=>`<label><input type="checkbox" name="position-secondary" value="${n}" ${v.secondary.includes(n)?'checked':''}>${n}</label>`).join('')}</div></fieldset><p class="notice">Ingen valg = ukjent posisjon. Hovedposisjon prioriteres ved balansert trekning.</p>`;}
function positionFromForm(v){return TCPositions.read({positions:{primary:v.getAll('position-primary'),secondary:v.getAll('position-secondary')}});}
function positionLine(p){const v=TCPositions.read(p);return `<small class="pos-line">${esc(TCPositions.label(p))}${v.secondary.length?' · også '+esc(v.secondary.join(' / ')):''}</small>`;}
function teamPositionCoverage(t){const ps=t.players.map(id=>S.players.find(p=>p.id===id)).filter(Boolean),c=TCPositions.coverage(TCKeepers.fixed(S)?ps.map(p=>{const v=TCPositions.read(p);return {...p,positions:{primary:v.primary.filter(x=>x!=='Keeper'),secondary:v.secondary.filter(x=>x!=='Keeper')}};}):ps),unknown=ps.filter(p=>!TCPositions.read(p).primary.length&&!TCPositions.read(p).secondary.length).length;return `<div class="role-coverage" aria-label="Mulig posisjonsdekning med ulike spillere">${TCPositions.groups.map((n,i)=>TCKeepers.fixed(S)&&i===0?'':`<span class="role-chip ${c.mask&(1<<i)?'covered':'missing'}">${c.mask&(1<<i)?'✓':'–'} ${n}</span>`).join('')}${unknown?`<small>${unknown} uavklart</small>`:''}</div>`;}
function drawPositionNote(){if(TCKeepers.fixed(S))return `<p class="notice">Faste keepere holdes utenfor begge trekninger. Balanserte lag vurderer forsvar, midtbane, angrep og målpoeng per økt blant utespillerne.</p>`;const ps=roster(),keepers=ps.filter(p=>{const v=TCPositions.read(p);return [...v.primary,...v.secondary].includes('Keeper');}).length;return `<p class="notice">Balansert trekning prioriterer keeperfordeling og dekning av forsvar, midtbane og angrep med ulike spillere. Hovedposisjoner foretrekkes, og målpoeng per økt brukes til å jevne ut lagene. ${keepers<S.count?`<b>${keepers} keeper${keepers===1?'':'e'} til ${S.count} lag – ikke alle kan få keeper.</b>`:''} ${ps.filter(p=>!TCPositions.read(p).primary.length&&!TCPositions.read(p).secondary.length).length} av de påmeldte har ukjent posisjon. Ingen posisjoner gjettes. «Trekk lag» er fortsatt tilfeldig.</p>`;}
