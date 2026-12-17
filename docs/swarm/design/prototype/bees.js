(()=>{
// 像素数据取自用户的 PixelQueenBee.tsx / PixelWorkerBee.tsx，原样保留；只把翅膀区域拆出来，另画一帧「下扇」
const Q = {
 base:[[3,3,1,1],[7,3,1,1],[13,3,2,1],[3,4,5,1],[12,4,3,1],[3,5,5,1],[11,5,4,1],[3,7,4,1],[9,7,2,1],[13,7,2,1],[5,8,2,1],[9,8,2,1],[13,8,2,1],[5,9,2,1],[9,9,2,1],[13,9,2,1],[3,10,4,1],[9,10,2,1],[13,10,2,1],[3,11,4,1],[9,11,2,1],[13,11,2,1],[3,12,4,1],[9,12,2,1],[13,12,2,1]],
 wl:[[13,3,2,1],[12,4,1,1],[14,4,1,1],[11,5,2,1],[14,5,1,1]],
 wm:[[13,4,1,1],[13,5,1,1]],
 lt:[[5,4,1,1],[3,7,1,1],[9,7,1,1],[13,7,1,1]],
 hl:[[3,3,1,1],[7,3,1,1],[4,4,1,1],[6,4,1,1],[5,5,1,1],[4,7,2,1],[10,7,1,1],[14,7,1,1],[9,8,1,1],[13,8,1,1]],
 sh:[[3,5,1,1],[7,5,1,1],[3,11,4,1],[9,11,2,1],[13,11,2,1]],
 dp:[[3,12,4,1],[9,12,2,1],[13,12,2,1]],
 ink:[[3,2,1,1],[5,2,1,1],[7,2,1,1],[11,2,4,1],[2,3,1,1],[4,3,1,1],[6,3,1,1],[8,3,1,1],[10,3,1,1],[15,3,1,1],[2,4,1,1],[8,4,1,1],[10,4,1,1],[15,4,1,1],[2,5,1,1],[8,5,1,1],[10,5,1,1],[15,5,1,1],[2,6,14,1],[0,7,3,1],[7,7,2,1],[11,7,2,1],[15,7,1,1],[2,8,1,1],[4,8,1,1],[7,8,2,1],[11,8,2,1],[15,8,1,1],[2,9,3,1],[7,9,2,1],[11,9,2,1],[15,9,1,1],[2,10,1,1],[7,10,2,1],[11,10,2,1],[15,10,2,1],[2,11,1,1],[7,11,2,1],[11,11,2,1],[15,11,1,1],[2,12,1,1],[7,12,2,1],[11,12,2,1],[15,12,1,1],[2,13,14,1],[5,14,1,1],[9,14,1,1],[13,14,1,1],[6,15,1,1],[10,15,1,1],[14,15,1,1]],
 wh:[[5,3,1,1],[11,3,2,1],[11,4,1,1],[3,8,1,1]],
 isWing:([x,y])=>x>=10&&y<=5,
 // 下扇帧：翅膀压平贴在背上
 wingB:{base:[[11,5,5,1]],wl:[[12,5,4,1]],ink:[[11,4,5,1],[10,5,1,1],[16,5,1,1]],wh:[[11,5,1,1]]},
};
const W = {
 base:[[11,4,2,1],[10,5,3,1],[9,6,4,1],[5,8,4,1],[11,8,2,1],[7,9,2,1],[11,9,2,1],[7,10,2,1],[11,10,2,1],[5,11,4,1],[11,11,2,1],[5,12,4,1],[11,12,2,1]],
 wl:[[11,4,2,1],[10,5,1,1],[12,5,1,1],[9,6,2,1],[12,6,1,1]],
 wm:[[11,5,1,1],[11,6,1,1]],
 lt:[[5,8,1,1],[11,8,1,1]],
 hl:[[6,8,2,1],[12,8,1,1],[11,9,1,1]],
 sh:[[5,11,4,1],[11,11,2,1]],
 dp:[[5,12,4,1],[11,12,2,1]],
 ink:[[9,3,4,1],[8,4,1,1],[13,4,1,1],[8,5,1,1],[13,5,1,1],[8,6,1,1],[13,6,1,1],[4,7,11,1],[2,8,3,1],[9,8,2,1],[13,8,2,1],[4,9,1,1],[6,9,1,1],[9,9,2,1],[13,9,2,1],[4,10,3,1],[9,10,2,1],[13,10,3,1],[4,11,1,1],[9,11,2,1],[13,11,2,1],[4,12,1,1],[9,12,2,1],[13,12,2,1],[4,13,11,1],[7,14,1,1],[11,14,1,1],[8,15,1,1],[12,15,1,1]],
 wh:[[9,4,2,1],[9,5,1,1],[5,9,1,1]],
 isWing:([x,y])=>x>=8&&y<=6,
 wingB:{base:[[9,6,5,1]],wl:[[10,6,4,1]],ink:[[9,5,5,1],[8,6,1,1],[14,6,1,1]],wh:[[9,6,1,1]]},
};
const LAYERS=[["base","var(--bee)",1],["wl","#fff",.82],["wm","#fff",.58],["lt","#fff",.65],["hl","#fff",.38],["sh","#000",.26],["dp","#000",.46],["ink","#1B1720",1],["wh","#fff",1]];
const rects=s=>s.map(([x,y,w,h])=>`<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join("");
function part(def,pick){return LAYERS.map(([k,f,o])=>{const s=(def[k]||[]).filter(pick);return s.length?`<g fill="${f}" fill-opacity="${o}">${rects(s)}</g>`:""}).join("")}
function rim(spanLists){const on=new Set();spanLists.flat().forEach(([x,y,w,h])=>{for(let i=0;i<w;i++)for(let j=0;j<h;j++)on.add((x+i)+","+(y+j))});const r=[];
 for(let y=-1;y<=18;y++)for(let x=-1;x<=18;x++){if(on.has(x+","+y))continue;let n=false;for(let dx=-1;dx<=1&&!n;dx++)for(let dy=-1;dy<=1;dy++)if(on.has((x+dx)+","+(y+dy))){n=true;break}if(n)r.push([x,y,1,1])}return `<g class="rim">${rects(r)}</g>`}
function beeSvg(kind){
 const d=kind==="queen"?Q:W;
 const all=k=>Object.values(k).filter(Array.isArray);
 const bodyS=all(d).map(l=>l.filter(s=>!d.isWing(s)));
 const rimA=rim([...bodyS,...all(d).map(l=>l.filter(s=>d.isWing(s)))]);
 const rimB=rim([...bodyS,...Object.values(d.wingB)]);
 const body=part(d,s=>!d.isWing(s));
 const wa=part(d,s=>d.isWing(s));
 const wb=LAYERS.map(([k,f,o])=>{const s=d.wingB[k]||[];return s.length?`<g fill="${f}" fill-opacity="${o}">${rects(s)}</g>`:""}).join("");
 return `<svg viewBox="-1 -1 20 20" shape-rendering="crispEdges"><g class="wa">${rimA}${wa}</g><g class="wb">${rimB}${wb}</g>${body}</svg>`;
}
// 5×5 像素状态角标
const GLYPH={
 wait1:["#####",".###.","..#..",".#.#.","#####"],
 wait2:["#####",".#.#.","..#..",".###.","#####"],
 bang:["..#..","..#..","..#..",".....","..#.."],
 zz:["####.","..#..",".#...","####.","....."],
 pause:[".....","##.##","##.##","##.##","....."],
};
function glyph(name){const g=GLYPH[name];let r="";g.forEach((row,y)=>[...row].forEach((c,x)=>{if(c==="#")r+=`<rect x="${x}" y="${y}" width="1" height="1"/>`}));return r}
function badge(state){
 if(state==="waiting")return `<svg class="badge b-wait" viewBox="-1 -1 7 7" shape-rendering="crispEdges"><rect x="-1" y="-1" width="7" height="7" class="bbg"/><g class="f1">${glyph("wait1")}</g><g class="f2">${glyph("wait2")}</g></svg>`;
 if(state==="blocked")return `<svg class="badge b-bang" viewBox="-1 -1 7 7" shape-rendering="crispEdges"><rect x="-1" y="-1" width="7" height="7" class="bbg"/><g>${glyph("bang")}</g></svg>`;
 if(state==="idle")return `<svg class="badge b-zz" viewBox="-1 -1 7 7" shape-rendering="crispEdges"><g>${glyph("zz")}</g></svg>`;
 if(state==="paused")return `<svg class="badge b-pause" viewBox="-1 -1 7 7" shape-rendering="crispEdges"><rect x="-1" y="-1" width="7" height="7" class="bbg"/><g>${glyph("pause")}</g></svg>`;
 return "";
}
const RETIRED="#8A8F98";
function bee(kind,color,state,size){
 const c=state==="retired"?RETIRED:color;
 return `<span class="bee s-${state} k-${kind}" style="--bee:${c};--u:${size/18}px;width:${size}px;height:${size}px">${beeSvg(kind)}${badge(state)}</span>`;
}
window.Bees={bee,RETIRED};
})();
