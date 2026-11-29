// Minimal rich-text editor (§3.25 Test Description): a contentEditable
// area with a real toolbar — bold, italic, underline, lists, font size —
// saving HTML. Built on document.execCommand so no extra dependency is
// needed; the stored value is the editor's innerHTML.
import { useEffect, useRef } from 'react';

export default function RichTextEditor({
  value, onChange, label,
}: {
  value: string; onChange: (html: string) => void; label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Keep the editable area in sync when the value changes from outside
  // (e.g. opening the modal for a different test).
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value) {
      ref.current.innerHTML = value || '';
    }
  }, [value]);

  function exec(command: string, arg?: string) {
    ref.current?.focus();
    document.execCommand(command, false, arg);
    if (ref.current) onChange(ref.current.innerHTML);
  }

  return (
    <div className="rte">
      {label && <span className="rte-label">{label}</span>}
      <div className="rte-toolbar" role="toolbar" aria-label="Text formatting">
        <button type="button" title="Bold" onClick={() => exec('bold')}><b>B</b></button>
        <button type="button" title="Italic" onClick={() => exec('italic')}><i>I</i></button>
        <button type="button" title="Underline" onClick={() => exec('underline')}><u>U</u></button>
        <button type="button" title="Bullet list" onClick={() => exec('insertUnorderedList')}>• List</button>
        <button type="button" title="Numbered list" onClick={() => exec('insertOrderedList')}>1. List</button>
        <select
          aria-label="Font size"
          defaultValue=""
          onChange={(e) => { if (e.target.value) exec('fontSize', e.target.value); e.target.value = ''; }}
        >
          <option value="" disabled>Font size</option>
          <option value="1">Small</option>
          <option value="3">Normal</option>
          <option value="5">Large</option>
          <option value="7">Huge</option>
        </select>
        <button type="button" title="Clear formatting" onClick={() => exec('removeFormat')}>Clear</button>
      </div>
      <div
        ref={ref}
        className="rte-body"
        contentEditable
        suppressContentEditableWarning
        onInput={() => { if (ref.current) onChange(ref.current.innerHTML); }}
        aria-label={label || 'Description'}
      />
    </div>
  );
}
