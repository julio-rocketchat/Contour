import { parseDocument, patchAppearance } from "./model.js";
import { fitNodeChanges } from "./text.js";

// Four tonal steps, light to dark. Each tuple has an ink chosen for its fill.
export const TONES=["Subtle","Soft","Standard","Strong"];
export const HUES=[
  ["Neutral","#F2F3F6","#DFE3EA","#687284","#343D4E"],
  ["Blue","#ECF4FF","#CFE3FF","#366ACA","#1E3971"],
  ["Violet","#F4F0FF","#E1D9FF","#7251C5","#442E80"],
  ["Teal","#E4F9F7","#B7ECE6","#057975","#0E4748"],
  ["Green","#EAF8ED","#C7ECCE","#317844","#204D35"],
  ["Amber","#FFF6DB","#FFE4A9","#985B0D","#573405"],
  ["Red","#FFEFEF","#FFD2D0","#B63D45","#71262F"],
  ["Rose","#FFF0F7","#F9D4E8","#AB3F77","#642448"],
];
export function swatch(hue,tone) {
  const row=HUES[hue];
  return {fill:row[tone+1],stroke:row[[2,3,4,3][tone]],fontColor:tone<2?row[4]:"#FFFFFF"};
}
export const THEMES={
  Minimal:{radius:8,width:1,hues:[0],tone:0,tip:8},
  Modern:{radius:16,width:1,hues:[1,2,3,4,7],tone:1,tip:10},
  Architectural:{radius:2,width:2,hues:[1,3,0,2],tone:3,tip:12},
  Sketch:{radius:6,width:2,hues:[5,4,7,1],tone:0,tip:11},
};
export function themeSource(source,name) {
  const preset=THEMES[name];
  if (!preset) throw new Error("Unknown diagram theme: "+name);
  const {nodes,edges}=parseDocument(source), patches=[],sketch=name==="Sketch";
  const roles=new Map();
  for (const n of nodes) {
    if (n.anchor || n.shape==="image" || n.blockLanguage) continue;
    const role=n.fill || n.shape;
    if (!roles.has(role)) roles.set(role,roles.size);
    const hue=preset.hues[roles.get(role)%preset.hues.length];
    const text={fontFamily:sketch?"sans":"mono",fontSize:n.container?12:14};
    if (n.shape!=="text") Object.assign(text,swatch(hue,n.container?0:preset.tone),{
      strokeWidth:preset.width,dashed:!!n.container,shadow:false,
      ...(n.shape==="rectangle" && {borderRadius:preset.radius}),
      ...((sketch || n.sketch) && {sketch}),
    });
    patches.push([n.id,fitNodeChanges(n,text)]);
  }
  const edge={width:preset.width,headSize:preset.tip,cornerRadius:preset.radius,fontFamily:sketch?"sans":"mono",fontSize:12,stroke:"#7D8193",dash:sketch};
  return patchAppearance(source,patches,new Set(edges.map(e=>e.id)),edge);
}

// Two light, deterministic pen passes. No time-based noise on pan or export.
export function pen(commands,pass) {
  let phase=pass*11;
  const jitter=()=>1.25*Math.sin(++phase*47.73);
  return commands.map(([op,...coords])=>[op,...coords.map(v=>v+jitter())]);
}
