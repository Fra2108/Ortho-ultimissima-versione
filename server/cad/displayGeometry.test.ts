import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanGenerators } from './displayGeometry.ts';
import { swungFrame, unfold, clipHalf } from './alignedSection.ts';
import { adviseOrientations } from './orientationAdvisor.ts';
import { buildCertifiedFeatureAxes, type AxialPosition2D } from './drafting.ts';
import { canonicalViewFrame, DEFAULT_TEACHING_FRAME, dot3 } from './frames.ts';
import { cuttingAnnotations } from './annotations.ts';
import type { RawMesh } from './stepLoader.ts';
import type { CurveData, Vec2, WireView } from './types.ts';
const f=canonicalViewFrame(DEFAULT_TEACHING_FRAME,'FRONT');
function line(a:Vec2,b:Vec2):CurveData{return {kind:'SHARP',visibility:'VISIBLE',points:[a,b]};}
function mesh(n:number):RawMesh {
  const pos:number[]=[],tri:number[]=[];
  for(const [j,r] of [10,10,5].entries()) for(let k=0;k<n;k++){
    const t=k*2*Math.PI/n;
    pos.push(r*Math.cos(t),j*10,r*Math.sin(t));
    if(j===2) continue;
    const a=j*n+k,b=j*n+(k+1)%n;
    tri.push(a,b,a+n,b,b+n,a+n);
  }
  return {indices:new Uint32Array(tri),positions:new Float64Array(pos),
    faces:[{first:0,last:tri.length/3-1}],bodyCount:1,faceBodyIds:[0],
    cylinders:[],cones:[],bounds:[-10,0,-10,10,20,10]};
}
function view():WireView {
  return {frame:f,name:'FRONT',curves:[line([0,0],[0,10]),line([10,0],[10,10]),line([0,10],[0,20]),
    line([-10,10],[10,10]),line([10,10],[5,20])],metrics:{},drafting:[],hatching:[],section:false,provenance:[]};
}
test('coaxial strips retain both silhouette edges and the shoulder',()=>{
  const v=view(); cleanGenerators(mesh(32),v);
  assert.deepEqual(v.curves,[view().curves[1],view().curves[3],view().curves[4]]);
  const prism=view(); cleanGenerators(mesh(8),prism); assert.equal(prism.curves.length,5);
});
test('six orthogonal presets, common vertical on all four lateral views',()=>{
  const all=adviseOrientations(mesh(32),undefined,true);
  assert.equal(new Set(all.map(c=>c.front.join())).size,6);
  for(const c of all){
    assert.equal(dot3(c.front,c.up),0);
    if(!c.front[1]) assert.deepEqual(c.up,[0,1,0]);
  }
});
test('Z-up mounting holes keep the same vertical through a quarter turn',()=>{
  const raw=mesh(32);
  raw.cylinders=[-1,0,1].map(x=>({axisPoint:[x,0,0],axisDir:[0,0,-1],radius:1,
    sMin:0,sMax:3,sweepRad:2*Math.PI,isBore:true,isFull:true}));
  const sides=adviseOrientations(raw,undefined,true).filter(c=>c.front[2]===0);
  assert.equal(sides.length,4);
  for(const c of sides) assert.deepEqual(c.up,[0,0,1]);
});
test('arm axis overshoots outer rim and ends at the hub, second axis reaches slot midpoint',()=>{
  const pos=(cx:number,cy:number,maxRadius:number)=>({cx,cy,maxRadius,hasVisibleCurve:true,isFull:true} as AxialPosition2D);
  const arc=(y:number,startAngle:number):CurveData=>({kind:'SHARP',visibility:'VISIBLE',points:[],
    primitive:{type:'arc',center:[50,y],radius:4.5,startAngle,endAngle:startAngle+Math.PI,ccw:true}});
  const axes=buildCertifiedFeatureAxes([pos(0,0,25),pos(-50,50,11)],[
    line([-58,42],[-14,-14]),line([-42,58],[14,14]),arc(12.5,0),arc(-12.5,Math.PI),
    line([45.5,12.5],[45.5,-12.5]),line([54.5,12.5],[54.5,-12.5])],undefined,3);
  assert.deepEqual(axes[0].points[1],[0,0]);
  const [x,y]=axes[0].points[0];
  assert.ok(Math.abs(Math.hypot(x+50,y-50)-14)<1e-8);
  assert.deepEqual(axes[1].points,[[0,0],[50,0]]);
});
test('aligned section preserves distances and clips hatching at hinge',()=>{
  const g=swungFrame(f,2,45);
  assert.deepEqual(g.origin,[0,0,-2]);
  assert.ok(Math.abs(dot3(g.view_direction,g.right))<1e-8);
  assert.throws(()=>swungFrame(f,0,180));
  assert.deepEqual(clipHalf([[-2,1],[2,3]],1),[[[0,2],[2,3]]]);
  const a={legacyCurves:[line([-4,1],[4,1])],hatching:[{kind:'HATCH' as const,points:line([-4,1],[4,1]).points,sources:[]}]};
  const v=unfold(a,{legacyCurves:[line([-2,2],[2,2])]},f,'FRONT','A-A');
  assert.deepEqual(v.curves.map(c=>c.points),[[[-4,1],[0,1]],[[0,2],[2,2]]]);
  assert.deepEqual(v.hatching[0].points,[[-4,1],[0,1]]);
  const top={...view(),name:'TOP',frame:canonicalViewFrame(DEFAULT_TEACHING_FRAME,'TOP')};
  const anns=cuttingAnnotations([view(),top],[{view:'FRONT',swing_deg:45}]);
  assert.equal(anns.TOP.length,2);
  assert.deepEqual(anns.TOP[0].points[0],anns.TOP[1].points[0]);
});
