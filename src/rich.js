import { Editor, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

const TypstSpan = Node.create({
  name: 'typstSpan',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ raw: { default: '' }, label: { default: '' }, plain: { default: false } }),
  renderHTML({ node }) {
    return ['span', { class: node.attrs.plain ? 'typst-literal' : 'typst-inline', contenteditable: 'false' }, node.attrs.label];
  },
  renderText: ({ node }) => node.attrs.label,
});

export function richEditor(element, content, update, oneLine = false) {
  return new Editor({
    element, content,
    extensions: [StarterKit.configure({
      blockquote: false, bulletList: false, orderedList: false, listItem: false, code: false,
      codeBlock: false, heading: false, horizontalRule: false, link: false,
      dropcursor: false, gapcursor: false, undoRedo: false, trailingNode: false,
    }), TypstSpan],
    editorProps: {
      attributes: { 'aria-label': 'Text bearbeiten', lang: 'de', spellcheck: 'true' },
      transformPastedHTML: () => '',
      handlePaste(view, event) {
        const text = event.clipboardData?.getData('text/plain');
        if (text == null) return false;
        if (oneLine) {
          view.dispatch(view.state.tr.insertText(text.replace(/\s*\r?\n\s*/g, ' ')));
          return true;
        }
        return false;
      },
      handleKeyDown: (_view, event) => oneLine && event.key === 'Enter',
    },
    onUpdate: ({ editor }) => update(editor.getJSON()),
  });
}
