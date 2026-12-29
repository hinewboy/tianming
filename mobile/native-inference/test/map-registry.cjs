// Load the official scenario registrations from a trusted extracted build.
const fs=require('node:fs');
const path=require('node:path');
const [web,out]=process.argv.slice(2);
const dir=path.resolve(web,'scenarios');
global.P={scenarios:[]};
for(const file of fs.readdirSync(dir).filter(name=>name.endsWith('.js')).sort()){
  require(path.join(dir,file));
  const scenario=P.scenarios.pop();
  const circuits=scenario.map.circuitRegistry.map(c=>[c.key || c.id,c.name,c.memberRegionIds]);
  const offices=[];
  function visit(nodes,parent,faction){
    for(const node of nodes){
      const key=node.id || parent+'/'+node.name;
      offices.push([faction,node.id,node.name,parent,'','',key,'department']);
      for(const p of node.positions || []){
        offices.push([faction,node.id,node.name,parent,p.id,p.name,p.id || key+'/'+p.name,'position']);
      }
      visit(node.subs || [],key,faction);
    }
  }
  for(const [faction,tree] of Object.entries(scenario.officeRegistryByFaction || {})){
    if(faction!==scenario.adminHierarchy.player.factionId)visit(tree,'',faction);
  }
  const geometry=scenario.map.regions.map(r=>{
    const g=r.geometry;
    const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates;
    const valid=polygons.length>0 && polygons.every(poly=>poly.length && poly.every(ring=>
      ring.length>=3 && ring.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)) &&
      new Set(ring.map(point=>point.join(','))).size>=3));
    return [r.id,r.parentId,valid,polygons.length];
  });
  fs.writeFileSync(path.join(out,scenario.id+'.json'),JSON.stringify({circuits,offices,geometry}));
}
