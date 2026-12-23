'use strict';
importScripts('./international.js?v=33','./development.js?v=11','./farm.js?v=27-dev','./prospects.js?v=11','./career.js?v=27-dev','./management.js?v=33','./amateur.js?v=54-perf','./hall.js?v=54-perf','./market.js?v=54-perf','./exchange.js?v=46-trade-pick','./negotiations.js?v=53-type-ab','./office.js?v=54-perf');
self.onmessage=async({data:{world,model,action}})=>{
 try {
  const [talent,ranks]=await Promise.all(['talent','ranks'].map(k=>fetch('./data/'+k+'.json').then(r=>r.json())));
  Growth.load(talent);Prospects.load(ranks);
  self.Season=await import('./season.js?v=54-perf');
  const progress=(day,len)=>{if(day%4===0||day===len)postMessage({day})};
  postMessage({world:Office.commit(world,{model,progress},action)})
 }catch(error){postMessage({failed:error.message})}
};
