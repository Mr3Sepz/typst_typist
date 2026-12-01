import copy from 'lucide/icons/copy.svg?raw';
import icon0 from 'lucide/icons/files.svg?raw';
import icon1 from 'lucide/icons/folder-open.svg?raw';
import icon2 from 'lucide/icons/save.svg?raw';
import icon3 from 'lucide/icons/download.svg?raw';
import icon4 from 'lucide/icons/pen-line.svg?raw';
import icon5 from 'lucide/icons/code-xml.svg?raw';
import icon6 from 'lucide/icons/list-tree.svg?raw';
import icon7 from 'lucide/icons/file-plus-2.svg?raw';
import icon8 from 'lucide/icons/file-text.svg?raw';
import icon9 from 'lucide/icons/settings-2.svg?raw';
import icon10 from 'lucide/icons/panels-top-left.svg?raw';
import icon11 from 'lucide/icons/sliders-horizontal.svg?raw';
import icon12 from 'lucide/icons/panel-right-close.svg?raw';
import icon13 from 'lucide/icons/panel-right.svg?raw';
import icon14 from 'lucide/icons/chevron-left.svg?raw';
import icon15 from 'lucide/icons/chevron-right.svg?raw';
import icon16 from 'lucide/icons/minus.svg?raw';
import icon17 from 'lucide/icons/plus.svg?raw';
import icon18 from 'lucide/icons/undo-2.svg?raw';
import icon19 from 'lucide/icons/redo-2.svg?raw';
import icon20 from 'lucide/icons/bold.svg?raw';
import icon21 from 'lucide/icons/italic.svg?raw';
import icon22 from 'lucide/icons/underline.svg?raw';
import icon23 from 'lucide/icons/strikethrough.svg?raw';
import icon24 from 'lucide/icons/list.svg?raw';
import icon25 from 'lucide/icons/list-ordered.svg?raw';
import icon26 from 'lucide/icons/heading.svg?raw';
import icon27 from 'lucide/icons/image.svg?raw';
import icon28 from 'lucide/icons/clipboard-list.svg?raw';
import icon29 from 'lucide/icons/square-dashed.svg?raw';
import icon30 from 'lucide/icons/notebook-pen.svg?raw';
import icon31 from 'lucide/icons/grid-3x3.svg?raw';
import icon32 from 'lucide/icons/lightbulb.svg?raw';
import icon33 from 'lucide/icons/square-check-big.svg?raw';
import icon34 from 'lucide/icons/file-plus.svg?raw';
import icon35 from 'lucide/icons/move-up.svg?raw';
import icon36 from 'lucide/icons/move-down.svg?raw';
import icon37 from 'lucide/icons/trash-2.svg?raw';
import icon38 from 'lucide/icons/grip-vertical.svg?raw';
import icon39 from 'lucide/icons/leaf.svg?raw';
import icon40 from 'lucide/icons/panel-top.svg?raw';
import icon41 from 'lucide/icons/book-open.svg?raw';
import icon42 from 'lucide/icons/list-checks.svg?raw';
import icon43 from 'lucide/icons/arrow-up.svg?raw';
import icon44 from 'lucide/icons/arrow-down.svg?raw';
import icon45 from 'lucide/icons/separator-horizontal.svg?raw';
import icon46 from 'lucide/icons/circle-alert.svg?raw';
import icon47 from 'lucide/icons/file-code-2.svg?raw';
import icon48 from 'lucide/icons/columns-2.svg?raw';
import icon49 from 'lucide/icons/maximize-2.svg?raw';
import icon50 from 'lucide/icons/chevron-down.svg?raw';
const icons = {
  copy,
  'files': icon0,
  'folder-open': icon1,
  'save': icon2,
  'download': icon3,
  'pen-line': icon4,
  'code-xml': icon5,
  'list-tree': icon6,
  'file-plus-2': icon7,
  'file-text': icon8,
  'settings-2': icon9,
  'panels-top-left': icon10,
  'sliders-horizontal': icon11,
  'panel-right-close': icon12,
  'panel-right': icon13,
  'chevron-left': icon14,
  'chevron-right': icon15,
  'minus': icon16,
  'plus': icon17,
  'undo-2': icon18,
  'redo-2': icon19,
  'bold': icon20,
  'italic': icon21,
  'underline': icon22,
  'strikethrough': icon23,
  'list': icon24,
  'list-ordered': icon25,
  'heading': icon26,
  'image': icon27,
  'clipboard-list': icon28,
  'square-dashed': icon29,
  'notebook-pen': icon30,
  'grid-3x3': icon31,
  'lightbulb': icon32,
  'square-check-big': icon33,
  'file-plus': icon34,
  'move-up': icon35,
  'move-down': icon36,
  'trash-2': icon37,
  'grip-vertical': icon38,
  'leaf': icon39,
  'panel-top': icon40,
  'book-open': icon41,
  'list-checks': icon42,
  'arrow-up': icon43,
  'arrow-down': icon44,
  'separator-horizontal': icon45,
  'circle-alert': icon46,
  'file-code-2': icon47,
  'columns-2': icon48,
  'maximize-2': icon49,
  'chevron-down': icon50,
};

export function renderIcons(parent = document) {
  parent.querySelectorAll('[data-icon]').forEach(element => {
    element.innerHTML = icons[element.dataset.icon] ?? '';
    element.setAttribute('aria-hidden', 'true');
  });
}
