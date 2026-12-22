import assert from 'node:assert/strict';
import {init,playPostseason} from '../docs/dynasty/season.js';
import {makeRound} from '../docs/dynasty/playoffs.js';
import {rosterDay,quota,registerPO} from '../docs/dynasty/roster-po.js';

const D={rates:()=>[.21,.08,.032,.155],environment:()=>[.21,.08,.032,.155]};
function fixture(seed,year=2006){
 const field={AL:['NYA','SEA','BOS','KCA'],NL:['SLN','ATL','LAN','NYN']};
 if(year===2019){field.AL.push('MIN');field.NL.push('SDN')}
 const ranked=Object.values(field).flat();
 const teams=Object.fromEntries(ranked.map(name=>[name,{name,board:{team:{}}}]));
 const w={year,teams,me:'NYA',seed,day:187,phase:'postseason',ps:[]};
 init(w);
 const p=w.season.post={...structuredClone(w.season),october:true,field,ranked,division:{NYA:1,SEA:2,BOS:1,KCA:3,SLN:4,ATL:5,LAN:6,NYN:5},rounds:[]};
 makeRound(p,year===2019?'WC':'DS',189);
 const r=p.rounds[0];r.rosters={};
 let id=9000000;
 for(const t of ranked){
  const add=pos=>{
   const v=[50,50,50,50,pos==='RP'?38:55,50,50];
   const q={id:++id,t,pos,name:pos+id,r:['SP','RP'].includes(pos)?'P':'B',s:'A',grade:50,level:7,career:{units:[{v,mu:v}]}};
   w.ps.push(q);return q;
  };
  const bats='C 1B 2B SS 3B LF CF RF DH C LF RF 1B'.split(' ');
  if(t==='SEA')bats.splice(2,3,'2B','LF','RF');
  const club=[...bats,...Array(4).fill('SP'),...Array(8).fill('RP')].map(add);
  r.rosters[t]=club.map(q=>q.id);
  if(t===w.me)for(const pos of ['C','IF','IF','CF','SP','RP'])add(pos).s='R';
  if(t==='SEA'){
   for(const q of club.filter(q=>q.r==='P'))p.usage[q.id]=q.pos==='SP'?{lastStart:188}:{pitches:[[188,40]]};
   for(const pos of ['3B','SP','SP','SP','SP',...Array(7).fill('RP')])add(pos).s='R';
  }
 }
 return w;
}
function run(w,scope,manual){playPostseason(w,{},D,{scope,manual})}
const w=fixture(1),p=w.season.post,original=structuredClone(w.ps);
run(w,'day');
const game=p.results.find(g=>g.pair.includes('SEA')),side=game.pair.indexOf('SEA');
const reserve=id=>original.find(q=>q.id===id)?.s==='R';
assert.equal(new Set(game.starters[side].map(x=>x[0])).size,9);
assert(game.starters[side].some(([id,k])=>k==='3B'&&reserve(id)));
assert(game.box[side].some(([id,pitch])=>pitch&&reserve(id)));
assert.deepEqual(w.ps,original);
console.log('PASS SEA day 189, concurrent series, 3B and rested starter');
const live=fixture(1);
run(live,'day',{mode:'start'});
assert(live.season.post.live);
run(live,'day',{mode:'finish'});
assert.deepEqual(live.season.post.results,p.results);
console.log('PASS manual pause/resume equals quick simulation');
for(const mode of ['thin','injured','no-fit','no-starter','no-bullpen','no-arms','no-catcher']){
 const x=fixture(5),post=x.season.post,r=post.rounds[0];
 const sea=x.ps.filter(q=>q.t==='SEA');
 const bats=sea.filter(q=>q.r==='B');
 if(mode==='thin')r.rosters.SEA=r.rosters.SEA.slice(0,7);
 if(mode==='no-arms')for(const q of sea.filter(q=>q.r==='P'))post.usage[q.id]={until:220};
 if(mode==='injured'){
  post.usage[bats[0].id]={until:220};
  post.banned={[sea.find(q=>q.s==='R'&&q.pos==='SP').id]:2};
 }
 if(mode==='no-fit')x.ps=x.ps.filter(q=>q.t!=='SEA'||q.pos!=='3B');
 if(mode==='no-starter'||mode==='no-bullpen'||mode==='no-catcher'){
  for(const q of sea)if(q.pos===({'no-starter':'SP','no-bullpen':'RP','no-catcher':'C'})[mode])post.usage[q.id]={until:220};
 }
 const daily=rosterDay(x,post,[{pair:['SEA','BOS']}],189).filter(q=>q.t==='SEA');
 assert(daily.length<=quota(x.year));
 assert.equal(new Set(daily.map(q=>q.id)).size,daily.length);
 assert(daily.every(q=>!(post.usage[q.id]?.until>189)&&!post.banned?.[q.id]));
 assert(daily.filter(q=>q.pos==='RP'&&!post.usage[q.id]).length>=5||mode==='no-bullpen'||mode==='no-arms');
 run(x,'day');
 const g=post.results.find(g=>g.pair.includes('SEA')),i=g.pair.indexOf('SEA');
 assert.equal(new Set(g.starters[i].map(a=>a[0])).size,9);
 assert(g.box[i].filter(row=>row[1]).length>=2,mode);
 console.log('PASS',mode);
}
for(let seed=1;seed<=12;seed++){
 const x=fixture(seed);
 run(x,'all');
 assert(x.season.post.winner);
}
console.log('PASS 12 full postseasons');
for(const year of [2006,2020,2026]){
 const x=fixture(9),post=x.season.post;
 x.year=year;
 const ids=post.rounds[0].rosters.SEA.slice();
 x.season.cutoff={SEA:ids};
 const daily=rosterDay(x,post,[{pair:['NYA','SEA']}],189);
 const team=daily.filter(q=>q.t==='SEA');
 assert(team.length<=quota(year));
 assert(team.filter(q=>q.r==='P').length<=13);
 assert(team.some(q=>q.pos==='3B'));
 assert.deepEqual(post.rounds[0].rosters.SEA,ids);
 assert.deepEqual(daily.filter(q=>q.t==='NYA').map(q=>q.id),post.rounds[0].rosters.NYA);
 console.log('PASS cutoff, roster limits, manual roster',year);
}

// 2019 AL #1 gets a bye. A save can still be on the wild-card screen when
// a multi-round simulation first needs a catcher in the Division Series.
function shortCatcher(){
 const x=fixture(7,2019),p=x.season.post;
 delete p.rounds[0].rosters.NYA; // No registration during the bye.
 const club=x.ps.filter(q=>q.t===x.me),[only,farm,other]=club.filter(q=>q.pos==='C');
 only.s='I';p.usage[only.id]={until:250};
 farm.s=other.s='M';farm.level=6;other.level=3;
 x.season.cutoff={NYA:club.filter(q=>q.s!=='M').map(q=>q.id)};
 x.teams.NYA.strategyPO={positions:{[only.id]:'C',[club[1].id]:'1B'},order:[only.id,club[1].id]};
 return {x,p,only,farm,other};
}
const caught=(p,index=0)=>{
 const g=p.results.filter(g=>g.pair.includes('NYA'))[index];
 const lineup=g.starters[g.pair.indexOf('NYA')];
 assert.equal(new Set(lineup.map(([id])=>id)).size,9);
 return lineup.find(([,pos])=>pos==='C')[0];
};
{
 const {x,p,farm,only}=shortCatcher(),before=structuredClone(x.ps),plan=structuredClone(x.teams.NYA.strategyPO);
 const saved=JSON.stringify(x);
 run(x,'all');
 assert(p.winner);
 assert.equal(caught(p),farm.id);
 assert.deepEqual(x.ps,before);
 assert.deepEqual(x.teams.NYA.strategyPO,plan);
 for(const r of p.rounds)assert(!r.rosters?.NYA?.includes(farm.id));
 const u=JSON.parse(saved);
 run(u,'round');
 const round=u.season.post.rounds.at(-1);
 assert.equal(round.key,'DS');
 run(u,'day',{mode:'start'});
 assert(u.season.post.live);
 const resumed=JSON.parse(JSON.stringify(u));
 run(resumed,'day',{mode:'finish'});
 const post=resumed.season.post;
 assert.equal(caught(post),farm.id);
 assert.deepEqual(post.results,p.results.slice(0,post.results.length));
 assert(!post.banned?.[only.id]);
 console.log('PASS 2019 NYA sole catcher injured, WC bye to title, reload during manual game');
}
{
 const {x,p,only,farm,other}=shortCatcher();
 run(x,'day');
 const r=p.rounds.at(-1),club=x.ps.filter(q=>q.t===x.me);
 const ids=club.filter(q=>q.r==='P'&&q.s==='A'||q.r==='B'&&q.s!=='M'&&q!==only).slice(0,25).map(q=>q.id);
 const game={pair:['NYA','SEA'],day:191,series:{games:[]}};
 assert.equal(ids.length,25);
 registerPO(x,{ids},game);
 const daily=(day=191,priority)=>rosterDay(x,p,[game],day,null,priority).filter(q=>q.t==='NYA');
 assert.equal(daily().length,25);
 assert(daily().some(q=>q.id===farm.id));
 assert(daily(191,()=>[other,farm]).some(q=>q.id===other.id));
 assert.deepEqual(r.rosters.NYA,ids);
 other.s='R';
 assert(daily().some(q=>q.id===other.id));
 other.recall=199;
 assert(daily().some(q=>q.id===farm.id));
 p.banned={[other.id]:3};other.recall=0;
 assert(daily().some(q=>q.id===farm.id));
 delete p.banned;other.s='M';
 const old=ids.slice();old[old.length-1]=only.id;
 r.rosters.NYA=old.slice();
 p.usage[only.id].until=192;
 assert(daily().some(q=>q.id===farm.id));
 assert.deepEqual(r.rosters.NYA,old);
 assert(daily(192).some(q=>q.id===only.id));
 assert(!daily(192).some(q=>q.id===farm.id));
 assert.throws(()=>registerPO(x,{ids},{...game,day:192}),/捕手/);
 console.log('PASS full roster, farm priority, recall, ban, return without a forced replacement');
}
{
 const {x,p,farm,other,only}=shortCatcher();
 p.usage[farm.id]={until:250};p.banned={[other.id]:4};
 const before=structuredClone(x.ps);
 run(x,'all');
 assert(p.winner);
 const bat=x.ps.find(q=>q.id===caught(p));
 assert(bat.t==='NYA'&&['A','R'].includes(bat.s)&&p.rounds[1].rosters.NYA.includes(bat.id)&&bat.r==='B'&&bat.pos!=='C'&&bat!==only);
 assert.deepEqual(x.ps,before);
 console.log('PASS no healthy organizational catcher, temporary emergency defense');
}
