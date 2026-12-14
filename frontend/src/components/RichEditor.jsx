import React,{useEffect,useMemo} from 'react';
import { useEditor,EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { TextStyleKit } from '@tiptap/extension-text-style';
import {Bold,Italic,Underline,Strikethrough,AlignLeft,AlignCenter,AlignRight,AlignJustify,List, ListOrdered,Undo2,Redo2,Heading1,Heading2,Quote,RemoveFormatting,Minus} from '../lib/icons.jsx';
function safeText(raw){const s=String(raw||''); if(/^\s*<(p|div|h[1-6]|ul|ol|blockquote|span|strong|em)\b/i.test(s))return s;return s.split(/\n\s*\n/).map(x=>`<p>${x.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>') || '<br>'}</p>`).join('');}
export default function RichEditor({value='',onChange,readOnly=false}){
  const editor = useEditor({
    extensions:[StarterKit,TextAlign.configure({types:['heading','paragraph']}),Placeholder.configure({placeholder:'Escribe aquí tu documento o genera un borrador con IA...'}),TextStyleKit],
    content:safeText(value),editable:!readOnly,immediatelyRender:false,
    onUpdate:({editor})=>onChange?.(editor.getHTML())
  });
  useEffect(()=>{if(editor){const html=safeText(value);if(editor.getHTML()!==html){editor.commands.setContent(html,{emitUpdate:false});}}},[editor,value]);
  useEffect(()=>{editor?.setEditable(!readOnly);},[editor,readOnly]);
  if(!editor)return <div className="card" style={{padding:30}}>Preparando editor...</div>;
  const tool=(label,icon,active,run,disabled=false)=>{const Icon=icon;return <button type="button" title={label} aria-label={label} aria-pressed={!!active} disabled={disabled||readOnly} className="icon-button" onClick={run}><Icon size={16}/></button>};
  return <><div className="editor-toolbar" role="toolbar" aria-label="Herramientas de formato">
    <label className="hint" htmlFor="editor-font">Fuente:</label><select id="editor-font" aria-label="Tipografía" disabled={readOnly} value={editor.getAttributes('textStyle').fontFamily?.includes('Times')?'Times New Roman':'Arial'} onChange={e=>editor.chain().focus().setFontFamily(e.target.value).run()}><option value="Arial">Arial</option><option value="Times New Roman">Times New Roman</option></select>
    <span className="divider-v"/>
    {tool('Negrita (Ctrl+B)',Bold,editor.isActive('bold'),()=>editor.chain().focus().toggleBold().run())}
    {tool('Cursiva (Ctrl+I)',Italic,editor.isActive('italic'),()=>editor.chain().focus().toggleItalic().run())}
    {tool('Subrayado (Ctrl+U)',Underline,editor.isActive('underline'),()=>editor.chain().focus().toggleUnderline().run())}
    {tool('Tachado',Strikethrough,editor.isActive('strike'),()=>editor.chain().focus().toggleStrike().run())}
    <span className="divider-v"/>
    {tool('Título 1',Heading1,editor.isActive('heading',{level:1}),()=>editor.chain().focus().toggleHeading({level:1}).run())}
    {tool('Título 2',Heading2,editor.isActive('heading',{level:2}),()=>editor.chain().focus().toggleHeading({level:2}).run())}
    <span className="divider-v"/>
    {tool('Alinear a la izquierda',AlignLeft,editor.isActive({textAlign:'left'}),()=>editor.chain().focus().setTextAlign('left').run())}
    {tool('Centrar',AlignCenter,editor.isActive({textAlign:'center'}),()=>editor.chain().focus().setTextAlign('center').run())}
    {tool('Alinear a la derecha',AlignRight,editor.isActive({textAlign:'right'}),()=>editor.chain().focus().setTextAlign('right').run())}
    {tool('Justificar',AlignJustify,editor.isActive({textAlign:'justify'}),()=>editor.chain().focus().setTextAlign('justify').run())}
    <span className="divider-v"/>
    {tool('Lista con viñetas',List,editor.isActive('bulletList'),()=>editor.chain().focus().toggleBulletList().run())}
    {tool('Lista numerada',ListOrdered,editor.isActive('orderedList'),()=>editor.chain().focus().toggleOrderedList().run())}
    {tool('Cita',Quote,editor.isActive('blockquote'),()=>editor.chain().focus().toggleBlockquote().run())}
    {tool('Línea divisoria',Minus,false,()=>editor.chain().focus().setHorizontalRule().run())}
    <span className="divider-v"/>
    {tool('Deshacer',Undo2,false,()=>editor.chain().focus().undo().run(),!editor.can().undo())}
    {tool('Rehacer',Redo2,false,()=>editor.chain().focus().redo().run(),!editor.can().redo())}
    {tool('Quitar formato',RemoveFormatting,false,()=>editor.chain().focus().unsetAllMarks().clearNodes().run())}
  </div><div className="editor-paper"><EditorContent editor={editor}/></div></>;
}
