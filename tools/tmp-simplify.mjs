import {NodeIO} from '@gltf-transform/core';import {weld,simplify,join,flatten,dedup,textureCompress,prune} from '@gltf-transform/functions';import {MeshoptSimplifier} from 'meshoptimizer';import sharp from 'sharp';
const [,,i,o,n]=process.argv;const d=await new NodeIO().read(i);
for(const m of d.getRoot().listMeshes())for(const p of m.listPrimitives()){for(const s of p.listSemantics())if(!['POSITION','NORMAL','TEXCOORD_0'].includes(s))p.setAttribute(s,null)}
for(const m of d.getRoot().listMaterials()){m.setNormalTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setEmissiveFactor([0,0,0])}
await MeshoptSimplifier.ready;let t=0;for(const m of d.getRoot().listMeshes())for(const p of m.listPrimitives())t+=p.getIndices().getCount()/3;
await d.transform(dedup(),flatten(),join({keepMeshes:false}),weld(),simplify({simplifier:MeshoptSimplifier,ratio:n/t,error:.02}),prune(),textureCompress({encoder:sharp,targetFormat:'jpeg',resize:[2048,2048]}));
t=0;for(const m of d.getRoot().listMeshes())for(const p of m.listPrimitives())t+=p.getIndices().getCount()/3;const g=await new NodeIO().writeBinary(d);await (await import('fs')).promises.writeFile(o,g);console.log(o,t,g.length)
