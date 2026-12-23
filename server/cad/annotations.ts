import type { CuttingAnnotation, Vec2, ViewKind, WireView } from './types.ts';
import { dot3, sub3, rotateVecAroundAxis } from './frames.ts';

export interface SectionSpecInput {
  view: ViewKind;
  offset_mm?: number;
  swing_deg?: number;
  label?: string;
}

export function cuttingAnnotations(
  views: WireView[],
  sections: SectionSpecInput[],
  targetNames?: string[]
): Record<string, CuttingAnnotation[]> {
  const byName = new Map<string, WireView>();
  for (const v of views) byName.set(v.name, v);

  const annotations: Record<string, CuttingAnnotation[]> = {};
  for (const v of views) annotations[v.name] = [];

  for (const section of sections) {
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
      if(section.swing_deg && Math.abs(dot3(frame.up,target.frame.view_direction))<.99999) continue;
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
