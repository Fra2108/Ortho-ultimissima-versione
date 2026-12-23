import type { CuttingAnnotation, TeachingFrame, Vec2, Vec3, ViewKind, WireView } from './types.ts';
import { add3, dot3, rotateVecAroundAxis, sub3 } from './frames.ts';
import { computeSectionTrace } from './sectioning/sectionPlaneBuilder.ts';
import { computeConcurrentTraceOnView } from './sectioning/concurrentEngine.ts';
import type {
  ConcurrentSectionDefinitionV2,
  ParametricSectionDefinition,
} from './sectioning/referenceTypes.ts';

export interface SectionSpecInput {
  view: ViewKind;
  offset_mm?: number;
  swing_deg?: number;
  label?: string;
  parametric?: ParametricSectionDefinition;
  concurrent?: ConcurrentSectionDefinitionV2;
}

function dirTeachingToWorld(v: Vec3, teaching: TeachingFrame): Vec3 {
  return [
    v[0] * teaching.x_axis[0] + v[1] * teaching.y_axis[0] + v[2] * teaching.z_axis[0],
    v[0] * teaching.x_axis[1] + v[1] * teaching.y_axis[1] + v[2] * teaching.z_axis[1],
    v[0] * teaching.x_axis[2] + v[1] * teaching.y_axis[2] + v[2] * teaching.z_axis[2],
  ];
}

function ptTeachingToWorld(p: Vec3, teaching: TeachingFrame): Vec3 {
  return add3(teaching.origin, dirTeachingToWorld(p, teaching));
}

export function cuttingAnnotations(
  views: WireView[],
  sections: SectionSpecInput[],
  targetNames?: string[],
  teaching?: TeachingFrame
): Record<string, CuttingAnnotation[]> {
  const byName = new Map<string, WireView>();
  for (const v of views) byName.set(v.name, v);

  const annotations: Record<string, CuttingAnnotation[]> = {};
  for (const v of views) annotations[v.name] = [];

  for (const section of sections) {
    // 1) Concurrent V2 (3-reference two-ray trace on compatible parent view)
    if (section.concurrent && teaching) {
      const cDef = section.concurrent;
      const parentName = cDef.parentViewId;
      if (targetNames && !targetNames.includes(parentName)) continue;
      const target = byName.get(parentName);
      if (!target) continue;
      const worldDef: ConcurrentSectionDefinitionV2 = {
        ...cDef,
        axisOrigin: ptTeachingToWorld(cDef.axisOrigin, teaching),
        axisDirection: dirTeachingToWorld(cDef.axisDirection, teaching),
        firstPlane: {
          ...cDef.firstPlane,
          origin: ptTeachingToWorld(cDef.firstPlane.origin, teaching),
          axisDirection: dirTeachingToWorld(cDef.firstPlane.axisDirection, teaching),
          radialDirection: dirTeachingToWorld(cDef.firstPlane.radialDirection, teaching),
          normal: dirTeachingToWorld(cDef.firstPlane.normal, teaching),
          observationDirection: dirTeachingToWorld(cDef.firstPlane.observationDirection, teaching),
          referencePoint: ptTeachingToWorld(cDef.firstPlane.referencePoint, teaching),
        },
        secondPlane: {
          ...cDef.secondPlane,
          origin: ptTeachingToWorld(cDef.secondPlane.origin, teaching),
          axisDirection: dirTeachingToWorld(cDef.secondPlane.axisDirection, teaching),
          radialDirection: dirTeachingToWorld(cDef.secondPlane.radialDirection, teaching),
          normal: dirTeachingToWorld(cDef.secondPlane.normal, teaching),
          observationDirection: dirTeachingToWorld(cDef.secondPlane.observationDirection, teaching),
          referencePoint: ptTeachingToWorld(cDef.secondPlane.referencePoint, teaching),
        },
      };
      const legs = computeConcurrentTraceOnView(worldDef, target);
      for (const leg of legs) {
        annotations[parentName].push({
          kind: 'CUTTING_PLANE',
          points: leg.points,
          direction: leg.direction,
          label: section.label ?? cDef.label,
          section_view: parentName,
          depth_mm: 0,
          bent_group_id: leg.bentGroupId,
          is_bent_vertex_at_start: leg.isVertexAtStart,
          is_bent_vertex_at_end: false,
          show_start_arrow: false,
          show_end_arrow: leg.showEndArrow,
        });
      }
      continue;
    }

    // 2) Parametric single-plane section trace
    if (section.parametric && teaching) {
      const pDef = section.parametric;
      const trace = computeSectionTrace({
        views: targetNames ? views.filter((v) => targetNames.includes(v.name)) : views,
        planeOriginWorld: ptTeachingToWorld(pDef.planeOrigin, teaching),
        planeNormalWorld: dirTeachingToWorld(pDef.planeNormal, teaching),
        observationDirectionWorld: dirTeachingToWorld(pDef.observationDirection, teaching),
        label: section.label ?? pDef.label,
        preferredParentView: pDef.parentViewId ?? section.view,
      });
      if (trace.parentView && trace.points && trace.direction) {
        annotations[trace.parentView].push({
          kind: 'CUTTING_PLANE',
          points: trace.points,
          direction: trace.direction,
          label: section.label ?? pDef.label,
          section_view: trace.parentView,
          depth_mm: 0,
          show_start_arrow: pDef.showArrows,
          show_end_arrow: pDef.showArrows,
        });
      }
      continue;
    }

    // 3) Legacy canonical view + offset / swing_deg trace
    const source = byName.get(section.view);
    if (!source) continue;
    const frame = source.frame;
    const normal = frame.view_direction;
    const candidates: Array<{ name: string; target: WireView; score: number }> = [];
    const order = ['FRONT', 'TOP', 'LEFT', 'RIGHT', 'BOTTOM', 'REAR'] as const;
    for (let idx = 0; idx < order.length; idx++) {
      const name = order[idx];
      if (targetNames && !targetNames.includes(name)) continue;
      const target = byName.get(name);
      if (!target || Math.abs(dot3(normal, target.frame.view_direction)) > 1e-8) continue;
      if (section.swing_deg && Math.abs(dot3(frame.up, target.frame.view_direction)) < 0.99999) continue;
      const points = target.curves.flatMap((c) => c.points);
      if (points.length === 0) continue;

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [px, py] of points) {
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      }
      const span = Math.max(maxX - minX, maxY - minY, 1);
      const fullCircles = target.curves.filter((c) => c.primitive?.type === 'circle');
      const maxCircDiam = fullCircles.reduce(
        (m, c) => Math.max(m, c.primitive?.type === 'circle' ? c.primitive.radius * 2 : 0),
        0
      );
      const isCircularFlangePlan = fullCircles.length >= 3 && maxCircDiam >= 0.88 * span;
      const score = idx + (isCircularFlangePlan ? 20 : 0) + (target.section ? 10 : 0);
      candidates.push({ name, target, score });
    }

    candidates.sort((a, b) => a.score - b.score);
    for (const { name, target } of candidates) {
      const points = target.curves.flatMap((c) => c.points);
      const tf = target.frame;
      let a = dot3(normal, tf.right);
      let b = dot3(normal, tf.up);
      const length = Math.hypot(a, b);
      if (length <= 1e-12) continue;
      a /= length;
      b /= length;
      const offsetMm = section.offset_mm ?? 0;
      const depth = (offsetMm + dot3(normal, sub3(frame.origin, tf.origin))) / length;
      const dir: Vec2 = [-b, a];
      const along = points.map((p) => p[0] * dir[0] + p[1] * dir[1]);
      const lo = Math.min(...along) - 5;
      const hi = Math.max(...along) + 5;
      const endpoints: [Vec2, Vec2] = [
        [a * depth + dir[0] * lo, b * depth + dir[1] * lo],
        [a * depth + dir[0] * hi, b * depth + dir[1] * hi],
      ];
      if (section.swing_deg) {
        const hinge: Vec2 = [a * depth, b * depth];
        const bentGroupId = `bent_${section.label ?? 'A-A'}_${section.view}`;
        for (const sign of [-1, 1] as const) {
          const rad = sign > 0 ? (section.swing_deg * Math.PI) / 180 : 0;
          const ray = rotateVecAroundAxis(frame.right, frame.up, rad);
          const n = rotateVecAroundAxis(normal, frame.up, rad);
          const u = sign * dot3(ray, tf.right);
          const v = sign * dot3(ray, tf.up);
          let reach = 0;
          for (const [x, y] of points) reach = Math.max(reach, (x - hinge[0]) * u + (y - hinge[1]) * v);
          const tip: Vec2 = [hinge[0] + u * (reach + 5), hinge[1] + v * (reach + 5)];
          const dirX = dot3(n, tf.right);
          const dirY = dot3(n, tf.up);
          const dirLen = Math.hypot(dirX, dirY) || 1;
          const leg: CuttingAnnotation = {
            kind: 'CUTTING_PLANE',
            points: [hinge, tip],
            direction: [dirX / dirLen, dirY / dirLen],
            label: section.label ?? 'A-A',
            section_view: section.view,
            depth_mm: offsetMm,
            swing_deg: section.swing_deg,
            bent_group_id: bentGroupId,
            is_bent_vertex_at_start: true,
            is_bent_vertex_at_end: false,
            show_start_arrow: false,
            show_end_arrow: true,
          };
          annotations[name].push(leg);
        }
        break;
      }
      annotations[name].push({
        kind: 'CUTTING_PLANE',
        points: endpoints,
        direction: [a, b],
        label: section.label ?? 'A-A',
        section_view: section.view,
        depth_mm: offsetMm,
      });
      break;
    }
  }

  return annotations;
}
