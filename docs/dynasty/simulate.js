'use strict';
importScripts('./career.js?v=6','./management.js?v=6','./office.js?v=6');
self.onmessage=async({data:{world,model,action}})=>{
 try {
  self.Season=await import('./season.js?v=6');
  const progress=(day,len)=>{if(day%4===0||day===len)postMessage({day})};
  postMessage({world:Office.commit(world,{model,progress},action)})
 }catch(error){postMessage({failed:error.message})}
};
