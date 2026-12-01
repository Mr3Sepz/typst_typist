import { editRange, inspectBlock, swapRanges } from './model.js';

// The links only exist in a second compiler pass. A link gives us the laid-out
// rectangles of its content, including text broken across lines or pages.
export function pageTargets(parse, model, source, namespace) {
  const targets = [];
  const insertions = [];
  let offset = 0;
  for (const block of model.blocks) {
    offset += block.leading.length;
    if (!['setting', 'comment'].includes(block.kind)) {
      const { fields, images } = inspectBlock(parse, block, { page: true });
      for (const target of [...fields.filter(field => field.type === 'rich' || field.callRange), ...images]) {
        const id = targets.length;
        targets.push({ ...target, id, key: `${block.id}:${target.type}:${target.movement?.range[0] ?? target.frame?.[0] ?? target.range[0]}`, blockId: block.id });
        const range = target.callRange ?? target.frame ?? target.range;
        const [start, end] = range;
        const url = `"${namespace}${id}"`;
        const markup = target.type === 'rich';
        insertions.push({ index: offset + start, text: markup ? `#std.link(${url})[` : `std.link(${url}, `, opening: true });
        insertions.push({ index: offset + end, text: markup ? ']' : ')', opening: false });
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

const pt = value => `${(Math.round(value * 10) / 10).toString()}pt`;

export function moveImage(source, target, dx, dy) {
  const movement = target.movement;
  const x = (movement?.x ?? 0) + dx;
  const y = (movement?.y ?? 0) + dy;
  const range = target.frame ?? target.range;
  const image = source.slice(...range);
  const updated = Math.abs(x) < .05 && Math.abs(y) < .05 ? image : `std.move(dx: ${pt(x)}, dy: ${pt(y)}, ${image})`;
  return editRange(source, movement?.range ?? range, updated);
}

export function sameImageGrid(a, b) {
  return a !== b && a.blockId === b.blockId && a.layout && b.layout && a.layout.group === b.layout.group && a.layout.cell !== b.layout.cell;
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
