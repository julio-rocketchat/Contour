import { div } from "gpui-kit";
import { h_flex, Input } from "gpui-base";
import { button } from "./ui.js";
import { parseDocument } from "./model.js";
import { copySelection } from "./clipboard.js";
import {templates,templateSource} from "./templates.js";
const key="studioComponents.v1";
function components() { return JSON.parse(localStorage.getItem(key) || "[]"); }

export function insertTemplate(view,index,cx) {
  if (!view.prepareSelection(cx)) return;
  try {
    const source=templateSource(index),{nodes,edges}=parseDocument(source);
    view.pasteText(copySelection(source,nodes.map(n=>n.id),edges.map(e=>e.id)),cx);
  } catch(error) {view.error=String(error);cx.notify();}
}

export function library(view,panel,action,colors) {
  panel.child(div().text_size(12).text_color(colors.muted).child("Templates · insert at viewport center"));
  templates.forEach(([name],i)=>panel.child(action("template-"+i,name,cx=>insertTemplate(view,i,cx))));
  panel.child(div().text_size(12).text_color(colors.muted).child("My components · stored locally"));
  const items=components();
  const change=(fn,cx)=>{
    try {
      const current=components();
      fn(current);
      localStorage.setItem(key,JSON.stringify(current));
      view.componentName.set_value("");view.removing=null;
    } catch (error) {view.error=String(error);}
    cx.notify();
  };
  if (view.selectionSize) panel.child(h_flex().gap(4).child(Input.new(view.componentName).flex_1().min_w(0).h(32))
    .child(button("component-save","Save selection",cx=>change(current=>{
      const name=view.componentName.value().trim();
      if (!name || current.some(c=>c.name===name)) throw new Error("Choose a unique component name.");
      const data=copySelection(view.source,view.selection,view.edgeSelection,view.documentPath);
      if (!data) throw new Error("Select objects to save.");
      current.push({name,data});
    },cx),colors)));
  if (!items.length && !view.selectionSize) panel.child(div().child("Select objects to save a reusable component."));
  items.forEach(({name,data},i)=>panel.child(h_flex().gap(4)
    .child(button("component-"+i,name,cx=>{if(view.prepareSelection(cx)) view.pasteText(data,cx);},colors).flex_1().min_w(0).overflow_hidden())
    .child(button("component-remove-"+i,view.removing===name?"Confirm removal":"Remove",cx=>{
      if (view.removing!==name) {view.removing=name;cx.notify();return;}
      change(current=>{const index=current.findIndex(item=>item.name===name && item.data===data);if(index>=0) current.splice(index,1);},cx);
    },colors))));
}
