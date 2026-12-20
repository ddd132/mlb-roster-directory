'use strict';
importScripts('./international.js?v=26-intl','./development.js?v=11','./farm.js?v=11','./prospects.js?v=11','./career.js?v=20-market1','./management.js?v=11','./amateur.js?v=26-intl','./hall.js?v=16','./market.js?v=20-market1','./office.js?v=26-intl');
self.onmessage=async({data:{world,model,action}})=>{
 try {
  const [talent,ranks]=await Promise.all(['talent','ranks'].map(k=>fetch('./data/'+k+'.json').then(r=>r.json())));
  Growth.load(talent);Prospects.load(ranks);
  self.Season=await import('./season.js?v=25-cover');
  const progress=(day,len)=>{if(day%4===0||day===len)postMessage({day})};
  postMessage({world:Office.commit(world,{model,progress},action)})
 }catch(error){postMessage({failed:error.message})}
};
