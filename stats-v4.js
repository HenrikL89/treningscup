/* V4: read-only calculations over the existing shared state. No database migration. */
const TCStats = (() => {
  const goal = e => ['goal','penGoal'].includes(e.type);
  const activity = m => m.status !== 'pending' || m.events.length || m.homeScore || m.awayScore;
  const unique = a => [...new Set(a.filter(id=>typeof id==='string'&&id))];
  const sameRank = (a,b) => a.pts===b.pts && a.gf-a.ga===b.gf-b.ga && a.gf===b.gf;
  const sessions = s => [{name:s.name,date:s.date,players:s.players,attendance:s.attendance,teams:s.teams,matches:s.matches},...s.archives];
  function table(s) {
    const rows=s.teams.map(t=>({...t,p:0,w:0,d:0,l:0,gf:0,ga:0,pts:0}));
    for(const m of s.matches.filter(m=>m.status==='done')){
      const a=rows.find(t=>t.id===m.home),b=rows.find(t=>t.id===m.away);if(!a||!b||a===b)continue;
      a.p++;b.p++;a.gf+=m.homeScore;a.ga+=m.awayScore;b.gf+=m.awayScore;b.ga+=m.homeScore;
      if(m.homeScore===m.awayScore){a.d++;b.d++;a.pts++;b.pts++;}else if(m.homeScore>m.awayScore){a.w++;b.l++;a.pts+=3;}else{b.w++;a.l++;b.pts+=3;}
    }
    return rows.sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf||a.name.localeCompare(b.name,'nb'));
  }
  // Explicit historical team snapshots only. Events can identify players in older matches.
  // A player appearing on both sides has no unambiguous match outcome.
  function matchSides(m){
    const side = k => new Set(unique([...(m.rosterAtPlay?.[k]||[]),...m.events.filter(e=>e.team===m[k]).flatMap(e=>[e.player,e.assist,e.subIn])]));
    const home=side('home'),away=side('away');for(const id of [...home])if(away.has(id)){home.delete(id);away.delete(id);}
    return {home,away};
  }
  function sessionInfo(s){
    const matches=s.matches, played=matches.filter(m=>m.status==='done'), started=matches.some(activity), complete=matches.length>0&&played.length===matches.length;
    const ranks=table(s), winners=complete&&ranks.length?ranks.filter(t=>sameRank(t,ranks[0])):[];
    const players=new Map();const ensure=id=>{if(!id||typeof id!=='string')return null;if(!players.has(id))players.set(id,{g:0,a:0,k:0,w:0,cups:0,bestMatch:0,hattricks:0,clean:0});return players.get(id);};
    const eventParticipants=new Set(), cupPlayers=new Set();let missing=0;
    for(const m of matches){
      const goals=new Map(), seen=new Set();const neutral=new Set();for(const k of ['home','away']){const id=m.keepersAtPlay?.[k]?.id;if(id&&m.keepersAtPlay[k].kind!=='internal'&&activity(m)){neutral.add(id);eventParticipants.add(id);ensure(id);if(m.status==='done'&&m[(k==='home'?'away':'home')+'Score']===0)ensure(id).clean++;}}
      for(const e of m.events){if(seen.has(e.id))continue;seen.add(e.id);if(activity(m))unique([e.player,e.assist,e.subIn]).forEach(id=>eventParticipants.add(id));if(!goal(e))continue;
        const p=ensure(e.player),a=ensure(e.assist);if(p){p.g++;goals.set(e.player,(goals.get(e.player)||0)+1);}if(a)a.a++;
      }
      if(m.status!=='done')continue;
      for(const [id,g] of goals){const p=ensure(id);p.bestMatch=Math.max(p.bestMatch,g);if(g>=3)p.hattricks++;}
      if(!m.rosterAtPlay)missing++;
      const sides=matchSides(m);
      for(const k of ['home','away']){const other=k==='home'?'away':'home';for(const id of sides[k]){if(neutral.has(id))continue;const p=ensure(id);p.k++;if(m[k+'Score']>m[other+'Score'])p.w++;if(m[other+'Score']===0)p.clean++;if(winners.some(t=>t.id===m[k]))cupPlayers.add(id);}}
    }
    for(const id of cupPlayers)ensure(id).cups=1;
    const present=started?new Set(unique([...(Array.isArray(s.attendance)?s.attendance:s.teams.flatMap(t=>t.players)),...eventParticipants])):new Set();
    for(const id of present)ensure(id);
    return {players,present,started,complete,winners,ranks,games:played.length,totalGames:matches.length,goals:played.reduce((n,m)=>n+m.homeScore+m.awayScore,0),missing};
  }
  function calculate(state,year='',month='',archiveOnly=false){
    const rows=new Map(), ensure=(id,name)=>{if(!id||typeof id!=='string')return null;if(!rows.has(id))rows.set(id,{id,name:name||'Ukjent spiller',g:0,a:0,legacy:0,sessions:0,arenaSessions:0,spondSessions:0,spondInvited:0,spondAccepted:0,k:0,w:0,cups:0,bestMatch:0,bestSession:0,bestAssist:0,hattricks:0,clean:0,history:[]});const p=rows.get(id);if(p.name==='Ukjent spiller'&&name)p.name=name;return p;};
    const within=d=>(!year||String(d).slice(0,4)===year)&&(!month||String(d).slice(5,7)===month);
    const all=sessions(state);state.players.forEach(p=>ensure(p.id,p.name));all.forEach(s=>s.players.forEach(p=>ensure(p.id,p.name)));
    let importedGoals=0,importedAttendance=0,sessionCount=0,games=0,missing=0,completeCups=0;
    const imported=new Map();for(const s of state.spondAttendance2026||[]){if(!within(s.date)||imported.has(s.date))continue;imported.set(s.date,{players:new Set(unique(s.players)),invited:Array.isArray(s.invited)?new Set(unique(s.invited)):null,basis:s.basis,title:s.title});}
    const legacySeen=new Set();if((!year||year==='2026')&&!month)for(const p of state.winnerGoals2026||[]){if(legacySeen.has(p.id)||!Number.isSafeInteger(p.goals)||p.goals<0)continue;const r=ensure(p.id,p.name);if(!r)continue;legacySeen.add(p.id);r.g+=p.goals;r.legacy+=p.goals;importedGoals+=p.goals;}
    const arenaDates=new Map(), seen=new Set();for(const s of (archiveOnly?all.slice(1):all)){
      if(!within(s.date))continue;
      const matches=s.matches.filter(m=>{if(seen.has(m.id))return false;seen.add(m.id);return true;});if(!matches.length)continue;
      const inf=sessionInfo({...s,matches});if(!inf.started)continue;
      games+=inf.games;missing+=inf.missing;if(inf.complete)completeCups++;
      if(!arenaDates.has(s.date))arenaDates.set(s.date,new Set());
      for(const id of inf.present)arenaDates.get(s.date).add(id);
      for(const [id,sp] of inf.players){const p=ensure(id),attended=inf.present.has(id);
        for(const k of ['g','a','k','w','cups','hattricks','clean'])p[k]+=sp[k];
        p.bestMatch=Math.max(p.bestMatch,sp.bestMatch);if(inf.complete||s!==all[0]){p.bestSession=Math.max(p.bestSession,sp.g);p.bestAssist=Math.max(p.bestAssist,sp.a);}
        p.history.push({date:s.date,name:s.name,g:sp.g,a:sp.a,k:sp.k,w:sp.w,cups:sp.cups,attended,source:'Treningscup'});
      }
    }
    for(const [date,ids] of arenaDates){sessionCount++;for(const id of ids){const p=ensure(id);p.sessions++;p.arenaSessions++;}}
    let importedSessions=0;
    for(const [date,record] of imported){
      if(record.invited)for(const id of record.invited){const p=ensure(id);p.spondInvited++;if(record.players.has(id))p.spondAccepted++;}
      if(arenaDates.has(date))continue;
      sessionCount++;importedSessions++;
      for(const id of record.players){const p=ensure(id);p.sessions++;p.spondSessions++;importedAttendance++;p.history.push({date,name:record.basis==='recorded'?'Spond – registrert oppmøte':'Spond – påmeldt',g:null,a:null,k:null,w:null,attended:true,source:'Spond'});}
    }
    const list=[...rows.values()].map(p=>({...p,total:p.g+p.a,gAvg:p.arenaSessions?(p.g-p.legacy)/p.arenaSessions:null,aAvg:p.arenaSessions?p.a/p.arenaSessions:null,rate:p.k?100*p.w/p.k:null,history:p.history.sort((a,b)=>b.date.localeCompare(a.date))}));
    return {list,g:list.reduce((n,p)=>n+p.g,0),a:list.reduce((n,p)=>n+p.a,0),games,sessionCount,importedGoals,importedSessions,importedAttendance,missing,completeCups};
  }
  function balance(players, count, history, random=Math.random){
    const map=new Map(history.map(p=>[p.id,p]));const rated=players.map(id=>{const p=map.get(id);return {id,r:((p?.total||0)-(p?.legacy||0)+2)/((p?.arenaSessions||0)+2),tie:random()};}).sort((a,b)=>b.r-a.r||a.tie-b.tie);
    const bins=Array.from({length:count},(_,id)=>({id,players:[],sum:0,tie:random()}));
    for(const p of rated){const b=[...bins].sort((a,b)=>a.players.length-b.players.length||a.sum-b.sum||a.tie-b.tie)[0];b.players.push(p.id);b.sum+=p.r;}
    return bins;
  }
  return {calculate,sessionInfo,balance,table};
})();
if(typeof module!=='undefined')module.exports=TCStats;
