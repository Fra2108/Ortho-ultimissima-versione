import type { Bounds6, BoxAnimation, FacePose, FaceProjection, Stroke, Vec2, Vec3, ViewKind, WireView } from './types.ts';
import { VIEW_KINDS } from './types.ts';
import { add3, cross3, DEFAULT_TEACHING_FRAME, dot3, mul3, sub3, canonicalViewFrame } from './frames.ts';
import { classifyDraftEntitySemantic } from './nextgen/semanticClassifier.ts';
import {
  DEFAULT_TANGENT_DISPLAY_MODE,
  inferTangentEdgeMetadata,
  resolveRenderingStyle,
  shouldRenderInTechnicalView,
  type TangentDisplayMode,
} from './nextgen/tangentPolicy.ts';

function rotateVec(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return add3(
    add3(mul3(v, c), mul3(cross3(axis, v), s)),
    mul3(axis, dot3(axis, v) * (1 - c))
  );
}

export interface RectangularBox {
  center: Vec3;
  half_extents: Vec3;
}

function extentAlong(box: RectangularBox, direction: Vec3): number {
  return (
    Math.abs(direction[0]) * box.half_extents[0] +
    Math.abs(direction[1]) * box.half_extents[1] +
    Math.abs(direction[2]) * box.half_extents[2]
  );
}

export function boxFromBounds(bounds: Bounds6, marginMm = 5, marginRatio = 0.05): RectangularBox {
  if (bounds.length !== 6 || !bounds.every(Number.isFinite)) {
    throw new Error('Six finite bounds required');
  }
  if (!Number.isFinite(marginMm) || !Number.isFinite(marginRatio) || Math.min(marginMm, marginRatio) < 0) {
    throw new Error('Margins must be finite and nonnegative');
  }
  const spans: Vec3 = [bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2]];
  if (Math.min(...spans) <= 0) {
    throw new Error('CAD bounds must have three positive spans');
  }
  return {
    center: [(bounds[0] + bounds[3]) / 2, (bounds[1] + bounds[4]) / 2, (bounds[2] + bounds[5]) / 2],
    half_extents: [
      spans[0] * (0.5 + marginRatio) + marginMm,
      spans[1] * (0.5 + marginRatio) + marginMm,
      spans[2] * (0.5 + marginRatio) + marginMm,
    ],
  };
}

export function closedPose(box: RectangularBox, name: ViewKind, rearParent: 'LEFT' | 'RIGHT' = 'LEFT'): FacePose {
  const frame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, name);
  return {
    name,
    center: add3(box.center, mul3(frame.view_direction, extentAlong(box, frame.view_direction))),
    right: frame.right,
    up: frame.up,
    normal: cross3(frame.right, frame.up),
    width: 2 * extentAlong(box, frame.right),
    height: 2 * extentAlong(box, frame.up),
    parent: name === 'FRONT' ? null : name === 'REAR' ? rearParent : 'FRONT',
  };
}

function hinge(box: RectangularBox, child: ViewKind, parent: ViewKind): [Vec3, Vec3] {
  const a = canonicalViewFrame(DEFAULT_TEACHING_FRAME, child);
  const b = canonicalViewFrame(DEFAULT_TEACHING_FRAME, parent);
  const point = add3(
    box.center,
    add3(
      mul3(a.view_direction, extentAlong(box, a.view_direction)),
      mul3(b.view_direction, extentAlong(box, b.view_direction))
    )
  );
  const axis = cross3(cross3(a.right, a.up), cross3(b.right, b.up));
  return [point, axis];
}

function foldPose(pose: FacePose, point: Vec3, axis: Vec3, angle: number): FacePose {
  return {
    ...pose,
    center: add3(point, rotateVec(sub3(pose.center, point), axis, angle)),
    right: rotateVec(pose.right, axis, angle),
    up: rotateVec(pose.up, axis, angle),
    normal: rotateVec(pose.normal, axis, angle),
  };
}

export function boxPoses(
  box: RectangularBox,
  progress: number,
  rearParent: 'LEFT' | 'RIGHT' = 'LEFT'
): Record<string, FacePose> {
  const result: Record<string, FacePose> = {};
  for (const name of VIEW_KINDS) {
    let pose = closedPose(box, name, rearParent);
    if (name !== 'FRONT') {
      const parent: ViewKind = name === 'REAR' ? rearParent : 'FRONT';
      const [point, axis] = hinge(box, name, parent);
      pose = foldPose(pose, point, axis, (progress * Math.PI) / 2);
      if (name === 'REAR') {
        const [p2, a2] = hinge(box, rearParent, 'FRONT');
        pose = foldPose(pose, p2, a2, (progress * Math.PI) / 2);
      }
    }
    result[name] = pose;
  }
  return result;
}

export function boxAnimation(
  box: RectangularBox,
  steps = 120,
  rearParent: 'LEFT' | 'RIGHT' = 'LEFT'
): BoxAnimation {
  const frames: Array<Record<string, FacePose>> = [];
  for (let i = 0; i <= steps; i++) {
    frames.push(boxPoses(box, i / steps, rearParent));
  }
  return {
    coordinate_frame: 'TEACHING_FRAME',
    units: 'mm',
    center: box.center,
    half_extents: box.half_extents,
    rear_parent: rearParent,
    frames,
  };
}

export function viewStrokes(
  view: WireView,
  showHidden = true,
  showCenters = true,
  tangentMode: TangentDisplayMode = DEFAULT_TANGENT_DISPLAY_MODE
): Stroke[] {
  const result: Stroke[] = [];
  for (let i = 0; i < view.curves.length; i++) {
    const c = view.curves[i];
    if (!showHidden && c.visibility === 'HIDDEN') continue;
    const meta =
      c.tangentMeta ??
      c.piece?.tangentMeta ??
      inferTangentEdgeMetadata({
        sourceEdgeId: c.provenance?.sourceEdgeId !== undefined ? `edge:${c.provenance.sourceEdgeId}` : undefined,
        sourceFaceIds: (c.provenance?.sourceFaceIds ?? []).map((f) => `face:${f}`),
        kind: c.kind,
        semantic: c.piece?.semantic,
        visibility: c.visibility,
        uncertainty: c.uncertainty,
        protectedBoundary: c.piece?.protectedBoundary,
        sourceKind: c.piece?.source.sourceKind,
      });
    // Non-destructive policy gate: original curves remain intact in CertifiedViewGeometry and view.curves
    if (!shouldRenderInTechnicalView(meta, tangentMode)) continue;
    const renderingStyle = resolveRenderingStyle(meta, tangentMode);
    if (renderingStyle === 'SUPPRESSED') continue;
    const explainId = c.provenance?.curveId ?? `${view.name}_c_${i}`;
    result.push({
      points: c.points,
      kind: c.kind,
      visibility: c.visibility,
      ...(c.primitive ? { primitive: c.primitive } : {}),
      explainId,
      ...(c.provenance?.nextGenSemantic ? { semanticClass: c.provenance.nextGenSemantic } : {}),
      geometryRole: meta.geometryRole,
      renderingStyle,
      tangentMeta: meta,
    });
  }
  for (const h of view.hatching) {
    result.push({ points: h.points, kind: h.kind, visibility: 'VISIBLE', semanticClass: 'SECTION_CUT' });
  }
  if (showCenters) {
    for (let i = 0; i < view.drafting.length; i++) {
      const d = view.drafting[i];
      result.push({
        points: d.points,
        kind: d.kind,
        visibility: 'VISIBLE',
        ...(d.primitive ? { primitive: d.primitive } : {}),
        ...(d.constraints ? { constraints: d.constraints } : {}),
        ...(d.secondaryMultiHub ? { secondaryMultiHub: true } : {}),
        explainId: `${view.name}_draft_${i}`,
        semanticClass: classifyDraftEntitySemantic(d),
      });
    }
  }
  if (view.break_lines && view.break_lines.length > 0) {
    for (let i = 0; i < view.break_lines.length; i++) {
      const bl = view.break_lines[i];
      if (bl.points.length >= 2) {
        result.push({
          points: bl.points,
          kind: 'BREAK_LINE',
          visibility: 'VISIBLE',
          explainId: `${view.name}_break_${i}`,
        });
      }
    }
  }
  return result;
}

export function faceProjection(view: WireView, box: RectangularBox): FaceProjection {
  const name = view.name as ViewKind;
  const frame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, name);
  const offset: Vec2 = [dot3(box.center, frame.right), dot3(box.center, frame.up)];
  const pose = closedPose(box, name);
  const strokes = viewStrokes(view).map((s) => ({
    points: s.points.map(([x, y]): Vec2 => [x - offset[0], y - offset[1]]),
    kind: s.kind,
    visibility: s.visibility,
    ...(s.semanticClass ? { semanticClass: s.semanticClass } : {}),
    ...(s.geometryRole ? { geometryRole: s.geometryRole } : {}),
    ...(s.renderingStyle ? { renderingStyle: s.renderingStyle } : {}),
  }));
  const allPts = strokes.flatMap((s) => s.points);
  let bounds: [number, number, number, number] | null = null;
  if (allPts.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of allPts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    bounds = [minX, minY, maxX, maxY];
  }
  return {
    view: view.name,
    coordinate_frame: 'FACE_LOCAL',
    units: 'mm',
    scale: 1,
    origin_offset: offset,
    width: pose.width,
    height: pose.height,
    bounds,
    strokes,
  };
}
