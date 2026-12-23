import type { RawMesh } from './stepLoader.ts';
import type { Vec2, Vec3, WireView, ViewFrame } from './types.ts';
import { dot3, sub3 } from './frames.ts';

type Ring = { r:number; h:number; points:Map<number,Vec3> };
type Strip = { axis:number; a:Ring; b:Ring };
const cache = new WeakMap<RawMesh,Strip[]>();

// Recognise regular coaxial rings connected by actual mesh edges.
// Preserve isolated polygonal prisms, flats, rims and silhouette generators.
function strips(raw:RawMesh) {
  const saved = cache.get(raw);
  if (saved) return saved;
  const found:Strip[] = [];
  const xyz = raw.positions, idx = raw.indices, box = raw.bounds;
  const mid = [0,1,2].map(k => (box[k]+box[k+3])/2);
  for (let axis=0;axis<3;axis++) {
    const i=(axis+1)%3, j=(axis+2)%3;
    const rings=new Map<string,Ring>(), ids:string[]=[], angles:number[]=[];
    for (let k=0;k<xyz.length;k+=3) {
      const x=xyz[k+i]-mid[i], y=xyz[k+j]-mid[j];
      const r=Math.hypot(x,y), h=xyz[k+axis];
      const id=h.toFixed(3)+'/'+r.toFixed(3);
      const angle=Math.round((Math.atan2(y,x)+Math.PI)*1e5)%628319;
      ids.push(id); angles.push(angle);
      let ring=rings.get(id);
      if (!ring) rings.set(id,ring={r,h,points:new Map()});
      ring.points.set(angle,[xyz[k],xyz[k+1],xyz[k+2]]);
    }
    for (const [id,ring] of rings) {
      const keys=[...ring.points.keys()].sort((a,b)=>a-b), n=keys.length;
      if(n<16 || keys.some((v,k)=>Math.abs(((keys[k+1]??keys[0]+628319)-v)*n/628319-1)>.02)) rings.delete(id);
    }
    if(rings.size<3) continue;
    const pairs=new Map<string,{a:Ring;b:Ring;seen:Set<number>}>();
    for(let k=0;k<idx.length;k++) {
      const u=idx[k],v=idx[k%3===2?k-2:k+1];
      if(angles[u]!==angles[v] || ids[u]===ids[v]) continue;
      const [s,t]=ids[u]<ids[v]?[ids[u],ids[v]]:[ids[v],ids[u]];
      const a=rings.get(s), b=rings.get(t);
      if(!a || !b || a.points.size!==b.points.size || Math.abs(a.h-b.h)<1e-4) continue;
      const key=s+'|'+t;
      let pair=pairs.get(key);
      if(!pair) pairs.set(key,pair={a,b,seen:new Set()});
      pair.seen.add(angles[u]);
    }
    const bands=[...pairs.values()].filter(p=>p.seen.size===p.a.points.size);
    if(bands.length>=2 && bands.some(p=>Math.abs(p.a.r-p.b.r)>.01))
      for(const {a,b} of bands) found.push({axis,a,b});
  }
  cache.set(raw,found);
  return found;
}

function uv(p:Vec3,f:ViewFrame):Vec2 {
  const d=sub3(p,f.origin);
  return [dot3(d,f.right),dot3(d,f.up)];
}

export function cleanGenerators(raw:RawMesh, view:WireView) {
  const f=view.frame, segments:Array<[Vec2,Vec2]>=[];
  for(const {axis,a,b} of strips(raw)) {
    const keys=[...a.points.keys()].sort((x,y)=>x-y), n=keys.length;
    const start=keys.map(k=>uv(a.points.get(k)!,f));
    for(let k=0;k<n;k++) {
      const p=start[k],q=uv(b.points.get(keys[k])!,f);
      const x=q[0]-p[0],y=q[1]-p[1];
      if(Math.hypot(x,y)<.001) continue;
      // Adjacent faces project to opposite sides only at an internal edge.
      const side=(r:Vec2)=>x*(r[1]-p[1])-y*(r[0]-p[0]);
      if(side(start[(k+n-1)%n])*side(start[(k+1)%n])>=-1e-9) continue;
      if(Math.abs(f.view_direction[axis])<1e-7 && Math.abs(a.h-b.h)<.001) continue;
      segments.push([p,q]);
    }
  }
  if(!segments.length) return;
  const keep=view.curves.filter(c=>{
    if(c.kind!=='SHARP' || c.points.length<2 || c.tangentMeta?.isSilhouette) return true;
    return !segments.some(([p,q])=>{
      const dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);
      return c.points.every(([x,y])=>{
        const along=((x-p[0])*dx+(y-p[1])*dy)/len;
        return along>=-.002 && along<=len+.002 && Math.abs((x-p[0])*dy-(y-p[1])*dx)<.002*len;
      });
    });
  });
  const removed=view.curves.length-keep.length;
  if(!removed) return;
  view.curves=keep;
  view.metrics.visible_count=keep.filter(c=>c.visibility==='VISIBLE').length;
  view.metrics.hidden_count=keep.length-view.metrics.visible_count;
  view.metrics.omitted_count=(view.metrics.omitted_count??0)+removed;
  view.metrics.suppressed_generators=removed;
}
