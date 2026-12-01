import { editRange, inspectBlock, swapRanges } from './model.js';
import { imagePlacements, imageRange, pt, ratio, transformedRange } from './image-placement.js';

// The links only exist in a second compiler pass. A link gives us the laid-out
// rectangles of its content, including text broken across lines or pages.
export function pageTargets(parse, model, source, namespace) {
  const targets = [];
  const insertions = [];
  const { placements } = imagePlacements(parse, model);
  let offset = 0;
  for (const block of model.blocks) {
    offset += block.leading.length;
    if (!['setting', 'comment'].includes(block.kind)) {
      const { fields, images } = inspectBlock(parse, block, { page: true });
      for (const target of [...fields.filter(field => field.type === 'rich' || field.callRange), ...images]) {
        const placement = target.floatingId && placements.get(target.floatingId);
        if (target.floatingId && !placement) continue;
        const id = targets.length;
        const startOfImage = transformedRange(target)[0];
        const key = target.floatingId ?? `${block.id}:${target.type}:${startOfImage}`;
        targets.push({ ...target, id, key, blockId: block.id, placement });
        const url = `"${namespace}${id}"`;
        if (placement) {
          insertions.push({ index: placement.markerAt, text: `, preview: ${url}` });
          continue;
        }
        const [start, end] = target.callRange ?? target.frame ?? target.range;
        const [before, after] = target.matchString ? [`std.link(${url})[#(`, ')]']
          : target.type === 'rich' ? [`#std.link(${url})[`, ']'] : [`std.link(${url}, `, ')'];
        insertions.push({ index: offset + start, text: before, opening: true });
        insertions.push({ index: offset + end, text: after, opening: false });
      }
    }
    offset += block.raw.length;
  }
  // Preserve all source outside the markers. Ties close one span before opening the next.
  const parts = [];
  let cursor = 0;
  for (const insertion of insertions.sort((a, b) => a.index - b.index || Number(a.opening) - Number(b.opening))) {
    parts.push(source.slice(cursor, insertion.index), insertion.text);
    cursor = insertion.index;
  }
  parts.push(source.slice(cursor));
  return { targets, mappedSource: insertions.length ? parts.join('') : null, namespace };
}

export function transformImage(source, target, { dx = 0, dy = 0, factor = 1 }) {
  const x = (target.movement?.x ?? 0) + dx;
  const y = (target.movement?.y ?? 0) + dy;
  const size = (target.scaling?.factor ?? 1) * factor;
  let image = source.slice(...imageRange(target));
  if (Math.abs(size - 1) >= .00005) {
    image = `std.scale(x: ${ratio(size)}, y: ${ratio(size)}, origin: std.top + std.left, reflow: false, ${image})`;
  }
  if (Math.abs(x) >= .05 || Math.abs(y) >= .05) image = `std.move(dx: ${pt(x)}, dy: ${pt(y)}, ${image})`;
  return editRange(source, transformedRange(target), image);
}

export function sameImageGrid(a, b) {
  return a !== b && !a.placement && !b.placement && a.blockId === b.blockId && a.layout && b.layout && a.layout.group === b.layout.group && a.layout.cell !== b.layout.cell;
}

export function swapImages(source, a, b) {
  const [first, second] = [a.range, b.range].sort((x, y) => x[0] - y[0]);
  return first[1] <= second[0] ? swapRanges(source, first, second) : source;
}

export function sameLayoutGroup(first, second) {
  return first.blockId === second.blockId && first.group === second.group && first.cell !== second.cell &&
    (first.bracketed && second.bracketed || first.parenthesized && second.parenthesized);
}

export function positionedImage(path, x, y, width) {
  return `#context {
  let origin = std.here().position()
  std.place(std.top + std.left, dx: ${pt(x)} - origin.x, dy: ${pt(y)} - origin.y, std.image(${JSON.stringify(path)}, width: ${pt(width)}))
}`;
}
