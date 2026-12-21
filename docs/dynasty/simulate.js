'use strict';
importScripts('./international.js?v=33','./development.js?v=11','./farm.js?v=27-dev','./prospects.js?v=11','./career.js?v=27-dev','./management.js?v=33','./amateur.js?v=35','./hall.js?v=33','./market.js?v=20-market1','./exchange.js?v=33','./negotiations.js?v=38-il','./office.js?v=38-il');
self.onmessage=async({data:{world,model,action}})=>{
 try {
  const [talent,ranks]=await Promise.all(['talent','ranks'].map(k=>fetch('./data/'+k+'.json').then(r=>r.json())));
  Growth.load(talent);Prospects.load(ranks);
  self.Season=await import('./season.js?v=39');
  const progress=(day,len)=>{if(day%4===0||day===len)postMessage({day})};
  postMessage({world:Office.commit(world,{model,progress},action)})
 }catch(error){postMessage({failed:error.message})}
};
