import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Expose private rules only inside this test process.
registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (url.endsWith("/draft/game.js")) result.source += "\nexport { pitchCall, inheritedWalk, considerPitcher, adjustLeagueMatchup };";
  if (url.endsWith("/draft/box-score.js")) result.source += "\nexport { decisions };";
  if (url.endsWith("/draft/forecast-roster.js")) result.source += "\nexport { injuryCalendar };";
  return result;
}});
const { pitchCall, inheritedWalk, considerPitcher, adjustLeagueMatchup } = await import("../docs/draft/game.js");
const { decisions, blankStats } = await import("../docs/draft/box-score.js");
const { canRemovePitcher, chooseReliever, leagueStarter, catcherRest, fieldTeam } = await import("../docs/draft/lineup.js");
const { rankClubs, recordMeeting, beginPlayoffs, nextPlayoffRound } = await import("../docs/draft/league-playoffs.js");
const { makePool, countAfterCall, pitchTransitions, seeded } = await import("../docs/draft/model.js");
const { injuryRecovery, leagueInjuryRisk, gameInjuryChance } = await import("../docs/draft/forecast-talent.js");
const { injuryCalendar } = await import("../docs/draft/forecast-roster.js");
const { canStart, pitchingRoom } = await import("../docs/draft/pitching-roles.js");
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const { withFielding } = await import("../docs/draft/fielding.js");
const { withRatings } = await import("../docs/draft/rating.js");
const arm = (id, role = "relief") => ({id, fielding:{C:{framing:0}},fieldPositions:[], roles:["pitching"], position:role === "starter" ? "SP" : "RP",
  pitching:{ability:70,stat:{}}, draftRating:{pitcher:{role,score:70,projection:4,left:4,right:4},risk:2}});
const pool = {players:Object.fromEntries([1,2,3,4,5,6,7,8].map(id=>[id,arm(id,id<=5?"starter":"relief")])),
  league:{hr:0.04,hit:0.3}};
const rotation = [1,2,3,4,5];
const schedule = {clubs:[{games:3,opening:[]},{}],day:10};
let failures = 0;
function check(name, fn) {
  try { fn(); console.log("PASS",name); }
  catch (error) { console.error("FAIL",name,error); failures++; process.exitCode=1; }
}
check("B1 #01 ABS count",()=>{
  const random=seeded("abs");
  let changes=0;
  for(let i=0;i<3000;i++){
    const p=pitchCall({random,year:2026,pool,state:{balls:3,strikes:2}}, {abs:2}, {
      pitching:[{pitches:0}],lineup:[{position:"C",id:1}],abs:2}, {target:[.22,.08,.01,.69]}, {pitchMix:{FF:1}});
    if(p.sampled==null || p.result===p.sampled) continue;
    assert.equal(p.end,p.result===0?1:0);
    changes++;
  }
  assert.ok(changes>0);
});
check("B1 #02 three batters + inherited walk",()=>{
  const line={entry:{inning:7},bf:2};
  assert.ok(!canRemovePitcher(line,7) && canRemovePitcher(line,8));
  assert.ok(canRemovePitcher({...line,bf:3},7));
  for(let b=0;b<=3;b++) for(let s=0;s<=2;s++)
    assert.equal(inheritedWalk(b,s),[20,21,30,31,32].includes(10*b+s));
});
check("B1 #03 WS home + head-to-head",()=>{
  const post=beginPlayoffs([[1,2,3,4,5,6],[7,8,9,10,11,12]],180);
  const records={1:{regular:{w:92,l:70}},7:{regular:{w:96,l:66}}};
  for(let i=0;i<3;i++){
    for(const s of post.series) s.winner=s.clubs[0];
    nextPlayoffRound(post,185+i*7,records);
  }
  assert.deepEqual(post.series.at(-1).clubs,[7,1]);
  const meetings={1:{},7:{}};
  recordMeeting(meetings[1],7,false);
  recordMeeting(meetings[7],1,true);
  assert.equal(rankClubs([1,7].map(id=>({id,w:90,l:72,r:700,ra:690})),meetings)[0].id,7);
});
check("B1 #05 W/L inherited runner",()=>{
  const box=Object.fromEntries([1,2,3,4].map(id=>[id,blankStats()]));
  box[1].pitch.O=12; box[2].pitch.O=6;
  const lead={id:10,side:0,before:{score:[1,1]},after:{score:[2,1]},scored:[{pitcher:3}]};
  const game={score:[2,1],events:[lead],teams:[{pitching:[{id:1},{id:2,entry:{event:11,score:[2,1],onBase:0}}]},
    {pitching:[{id:3},{id:4,entry:{event:8,score:[1,1],onBase:1}}]}]};
  const result=decisions(game,box);
  assert.equal(result.win,2); assert.equal(result.loss,3); assert.equal(result.save,null);
});
check("B1 #16 October rotation",()=>{
  const first=usage=>leagueStarter(rotation,{rotation},pool,usage,{...schedule,postseason:true},0).starter;
  assert.equal(first({}),1); assert.equal(first({1:{lastStart:8}}),2);
});
check("B1 #17 October catcher rest",()=>{
  const rest=(days,post)=>catcherRest(pool.players[1],{caught:125,catchDays:days},10,post);
  assert.ok(rest([8,9],false) && !rest([8,9],true) && rest([7,8,9],true));
});
check("B1 #18 manual local replacements",()=>{
  const read = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
  const compressed = name => JSON.parse(gunzipSync(read(name + ".json.gz")));
  const archive = compressed("draft-forecast");
  archive.minor = compressed("draft-expansion");
  const snapshot = JSON.parse(read("rosters.json"));
  const fieldingArchive = compressed("draft-fielding");
  const pool = withFielding(withRatings(makePool(snapshot, compressed("draft-stats"), archive.minor), archive), fieldingArchive, archive);
  const witt=pool.players[677951];
  const players=Object.values(pool.players);
  const positions = ["SS", "2B", "CF", "LF", "RF", "3B", "1B", "C", "DH"];
  const plannedDefense = positions.map((position, index) => ({ id: 8000000 + index, position }));
  const fielder = (id, position, ranges) => ({ ...witt, id, position, fieldPositions: Object.keys(ranges),
    fielding: Object.fromEntries(Object.entries(ranges).map(([pos, range]) => [pos, { range, errorRate: 0.02,
      neutralError: 0.02, arm: 0, dp: 0, framing: 0, throwing: 0, blocking: 0 }])) });
  const [short, second, center, left] = plannedDefense.map(row => row.id);
  const swing = fielder(second, "2B", { SS: 0.060, "2B": 0.065 });
  const shortReserve = fielder(8000010, "SS", { SS: 0.034, "2B": -0.038 });
  const secondReserve = fielder(8000011, "2B", { "2B": 0.066 });
  const centerCover = fielder(left, "LF", { LF: 0.03, CF: 0.06 });
  const cornerReserve = fielder(8000012, "LF", { LF: 0.05 });
  const catchOrFirst = fielder(8000013, "C", { C: 0, "1B": 0.08 });
  const firstProspect = fielder(8000014, "1B", { "1B": 0.02 });
  const freshRightFielder = fielder(8000015, "RF", { RF: 0.059 });
  const defensePool = { ...pool, players: { ...pool.players, ...Object.fromEntries([
    ...plannedDefense.map(({ id, position }) => fielder(id, position, { [position]: 0.06 })),
    swing, shortReserve, secondReserve, centerCover, cornerReserve, catchOrFirst, firstProspect, freshRightFielder,
  ].map(player => [player.id, player])) } };
  const opening = plannedDefense.map(row => row.id);
  const starter = players.find(canStart).id;
  const scheduled = { day: 1, number: 1, date: "2026-04-01", clubs: [{ opening, games: 0 }] };
  const damaged = { [short]: { until: 8 }, [center]: { until: 10 } };
  const teamLineup = (bench, usage, game = scheduled, manualHands = ["right"]) => fieldTeam([...opening, starter, ...bench],
    { lineup: plannedDefense, rotation: [starter], bench, manualHands }, defensePool, usage, game,
    0, { starter, expected: starter, rotation: [starter] }, "R").lineup;
  const defenseOf = lineup => Object.fromEntries(lineup.map(row => [row.position, row.id]));
  const firstBench = [shortReserve.id, cornerReserve.id];
  const patched=teamLineup(firstBench,damaged);
  assert.deepEqual(defenseOf(patched),{...defenseOf(plannedDefense),SS:shortReserve.id,CF:cornerReserve.id});
});
if (!process.argv.includes("--batch1")) {
check("B2 #13 absorption + pace",()=>{
  const target=[.238,.083,.012,.667];
  function visit(b,s) {
    const w=pitchTransitions(b,s,target);
    const total=w.reduce((a,b)=>a+b,0);
    const result=[0,0,0,0,total];
    let denom=total;
    w.forEach((weight,i)=>{
      const next=countAfterCall(b,s,i);
      if(next.end!=null) result[next.end]+=weight;
      else if(next.balls===b && next.strikes===s) denom-=weight;
      else visit(next.balls,next.strikes).forEach((x,k)=>result[k]+=weight*x);
    });
    return result.map(x=>x/denom);
  }
  const result=visit(0,0);
  target.forEach((x,i)=>assert.ok(Math.abs(result[i]-x)<1e-12));
  assert.ok(result[4]>3.80 && result[4]<3.90);
});
check("B2 #13 repeat hitter + pitch load",()=>{
  const ctx={pool,schedule,usage:[{}],state:{home:0}};
  const face=(id,pitches,bf)=>{
    const m={baseline:{hr:.03,hit:.3},target:[.22,.08,.01,.69]};
    adjustLeagueMatchup(m,ctx,{id},pool.players[1],{side:1},{side:0,starter:1},{pitches,bf});
    return m.context.exposure;
  };
  const a=face(11,5,0),b=face(11,40,9),c=face(11,75,18);
  assert.ok(a<b && b<c && c-b<.07);
  assert.equal(face(12,75,17),face(13,75,18));
  assert.ok(face(14,95,21)>face(15,50,12));
});
const team=()=>({side:0,starter:1,pitcher:1,rotation,closer:8,high:new Set([7,8]),bench:[2,3,4,5,6,7,8],
  used:new Set([1]),active:new Set(Object.keys(pool.players).map(Number)),injured:new Set(),
  pitching:[{id:1,bf:23,outs:18,pitches:82,entry:null}]});
check("B2 #13 efficient start + early hook",()=>{
  for(const [runs,inningRuns,traffic,hook] of [[0,0,5,false],[4,4,8,false],[5,4,8,false],[5,5,8,true],[5,4,9,true],[6,4,8,true]]){
    const t=team();
    if(runs) Object.assign(t.pitching[0],{outs:8,bf:8+traffic,pitches:61});
    const state={inning:runs?3:7,outs:runs?2:0,bases:[null,null,null],score:[2,runs],balls:0,strikes:0,side:1};
    considerPitcher({pool,schedule,usage:[{}],state,lines:[[],[0,runs-inningRuns,inningRuns]],events:[]},t);
    assert.equal(t.pitcher!==1,hook);
  }
});
check("B2 #14 rotation excluded + setup/closer + rest",()=>{
  const pick=(inning,lead,usage={},crisis=false,t=team())=>
    chooseReliever(t,pool,usage,schedule,{inning,lead,outs:0,crisis,runners:crisis?3:0},false)?.id;
  const homePick=(inning,home)=>chooseReliever(team(),pool,{},schedule,{inning,lead:0,outs:0,homeTie:home===0},false)?.id;
  assert.equal(homePick(9,0),8); assert.equal(homePick(10,0),8); assert.notEqual(homePick(9,1),8);
  const spot={...team(),bench:[9]};
  assert.equal(chooseReliever(spot,{players:{...pool.players,9:arm(9,"starter")}},
    {9:{lastStart:2,seasonStarts:5}},schedule,{inning:7,lead:1,outs:0},false),null);
  assert.equal(pick(7,1),7); assert.equal(pick(8,2),7); assert.equal(pick(9,3),8);
  assert.equal(pick(8,1,{},true),8); assert.notEqual(pick(9,0),8);
  assert.equal(pick(9,1,{8:{pitches:[[9,28]]}}),7);
  assert.equal(pick(7,1,{},false,{...team(),bench:[2,3,4,5]}),undefined);
  assert.ok(pitchingRoom(pool.players[7],{outs:210},{starter:false,high:true})>=15);
});
check("B2.1 #14 bridge, low pressure, ninth-inning handoff",()=>{
  for(const [inning,lead,outs,pitches,keep] of [
    [8,1,2,15,true], [8,1,2,16,false], [8,1,3,14,false], [8,3,3,14,false], [8,4,3,14,true],
    [8,-1,3,14,true], [8,-1,3,15,false], [9,1,2,12,false], [9,0,2,12,false]
  ]){
    const t=team();
    t.pitcher=7;
    t.used.add(7);
    t.pitching.push({id:7,bf:3,outs,pitches,entry:{inning:inning-1}});
    const state={inning,home:0,side:1,outs:0,bases:[null,null,null],score:[4+lead,4],balls:0,strikes:0};
    considerPitcher({pool,schedule,usage:[{}],state,events:[]},t,true);
    assert.equal(t.pitcher===7,keep);
    if(inning===9) assert.equal(t.pitcher,8);
  }
});
check("B2 #14 considerPitcher uses live home side for ninth-inning ties",()=>{
  assert.ok(!("home" in schedule));
  for(const home of [0,1]){
    const t=team();
    const state={inning:9,home,side:1,outs:0,bases:[null,null,null],score:[3,3],balls:0,strikes:0};
    Object.assign(t.pitching[0],{outs:24,bf:31,pitches:102});
    considerPitcher({pool,schedule,usage:[{}],state,lines:[[],Array(9).fill(0)],events:[]},t,true);
    assert.equal(t.pitcher,home===0?8:7);
  }
});
check("B2 #15 recovery distribution + IL + postseason",()=>{
  for(const pitcher of [true,false]) for(const tier of [1,2,3]){
    const risk=leagueInjuryRisk(tier,pitcher);
    const random=seeded("IL"+tier+pitcher);
    let medium=0;
    for(let i=0;i<20000;i++){
      const {il,days}=injuryRecovery(risk,random);
      assert.equal(il,days>=60?60:pitcher?15:10);
      assert.ok(days>=il);
      if(days>=20 && days<60) medium++;
    }
    assert.ok(medium>=7000 && medium<=8000);
    for(const played of [true,false]) assert.equal(gameInjuryChance(risk.hazard,7,played,true),
      .7*gameInjuryChance(risk.hazard,1,played,false));
    const draws=[.5,0,risk.long+.1,.5];
    const {stints}=injuryCalendar({id:1,durability:{tier}},()=>draws.shift()??1,10,pitcher,[]);
    assert.deepEqual(stints,[{id:1,from:0,to:40,il:risk.short}]);
  }
});
}
console.log("FAIL",failures);
