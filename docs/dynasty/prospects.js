const Prospects=(()=>{
 let db=typeof require==='function'?require('./data/ranks.json'):{};
 const rank=(year,id)=>db[year]?.[id]||0;
 const future=n=>n?Math.round(70-16*Math.sqrt((n-1)/99)):0;
 return {rank,future,load:a=>db=a}
})();
if(typeof module==='object')module.exports=Prospects;
