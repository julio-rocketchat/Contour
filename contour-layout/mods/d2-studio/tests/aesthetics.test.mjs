import assert from 'node:assert/strict';
import {test} from 'node:test';
import {THEMES,themeSource,HUES,TONES,swatch} from '../themes.js';
import {autoLayoutSource,parseDocument,patchEdge,patchNode,declarationRange} from '../model.js';
import {fitEditedLabel} from '../text.js';
import {templates,templateSource} from '../templates.js';
import {paperLines,backgrounds} from '../paper.js';
import {roundedRoute,labelLeg} from '../connectors.js';
import {PALETTES} from '../design.js';

const source='a: Client {left: -5; top: 50; width: 144; height: 80}\nb: Gateway\nc: Store {shape: cylinder}\na -> b -> c: request # keep\n';
const topology=s=>parseDocument(s).edges.map(e=>[e.source,e.target,e.label]);
test('all presets preserve chained labels, manual displacement, coordinates and ordinary comments',()=>{
  const moved=patchEdge(source,'edge-0',{labelOffset:{x:12,y:-15},labelPlate:true,headSize:7,cornerRadius:22});
  for(const name of Object.keys(THEMES)) {
    const styled=themeSource(moved,name),graph=parseDocument(styled);
    assert.deepEqual(topology(styled),topology(source));
    assert.equal(graph.nodes[0].x,-5);
    assert.deepEqual(graph.edges[0].labelOffset,{x:12,y:-15});
    assert.equal(graph.edges[0].labelPlate,true);
    assert.equal(graph.edges[1].headSize,THEMES[name].tip);
    const portable=autoLayoutSource(styled);
    assert.match(portable,/# keep/);assert.doesNotMatch(portable,/@d2-studio|left:|top:/);
    assert.deepEqual(topology(portable),topology(source));
  }
});
test('gallery diagrams retain topology when exported as ordinary D2',()=>{
  templates.forEach(([,raw],i)=>{
    const portable=autoLayoutSource(templateSource(i));
    assert.deepEqual(topology(portable),topology(raw));
    assert.doesNotMatch(portable,/@d2-studio|left:|top:/);
  });
});
test('reveal source respects UTF-16 offsets and reversed edges',()=>{
  const s='# café 𝄞\na: Header\nb <- a: ok';
  for (const [id,edge,literal] of [['a',null,'a: Header'],[null,'edge-0','b <- a: ok']]) {
    const {start,end}=declarationRange(s,id,edge);assert.equal(s.slice(start,end),literal);
  }
});
test('fork labels use distinct legs even if the longest run is shared',()=>{
  const {edges}=parseDocument(templateSource(1));
  const labels=edges.filter(e=>e.label);
  assert.deepEqual(labels.map(e=>e.label),['Yes','No']);
  const heights=labels.map((edge,i)=>{
    const y=i?64:-64;
    const route=[{x:0,y:0},{x:120,y:0},{x:120,y},{x:180,y}];
    const leg=labelLeg(route,edge.branch);
    return (route[leg-1].y+route[leg].y)/2;
  });
  assert.deepEqual(heights,[-64,64]);
});
test('parallel lanes avoid pinned routes and large radii cannot reverse short legs',()=>{
  const {edges}=parseDocument('a -> b\nb -> a\na -> b # @d2-studio {"via":{"x":0,"y":0}}');
  assert.deepEqual(edges.map(e=>e.lane),[-.5,.5,undefined]);
  let corner;
  roundedRoute([{x:0,y:0},{x:4,y:0},{x:4,y:6}],20,()=>{},p=>{corner=p;});
  assert.deepEqual(corner[0],{x:2,y:0});assert.deepEqual(corner[3],{x:4,y:2});
});
test('labels only grow existing frames on overflow, image alpha round-trips as a D2 attribute',()=>{
  const node=parseDocument(source).nodes[0];
  assert.deepEqual(fitEditedLabel(node,'OK'),{label:'OK'});
  assert.ok(fitEditedLabel(node,'Line\n'.repeat(7)).height>80);
  const file=patchNode('pic: {shape: image; icon: "./pic.png"}','pic',{opacity:.5});
  assert.equal(parseDocument(autoLayoutSource(file)).nodes[0].opacity,.5);
  assert.throws(()=>patchNode(file,'pic',{opacity:2}),/Opacity/);
});
test('paper remains aligned across positive and negative pan, no unbounded grid at low zoom',()=>{
  for(const [kind] of backgrounds) {
    const draw=x=>{const out=[];paperLines(kind,{x,y:-80,zoom:.03125},{width:800,height:450},(...args)=>out.push(args));return out;};
    if (kind==='plain') assert.deepEqual(draw(0),[]);
    else {const lines=draw(-32);assert.ok(lines.length>0&&lines.length<5000);if(kind!=='iso')assert.deepEqual(lines,draw(32));}
  }
});
function light(hex) {
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}
function contrast(a,b) {const values=[light(a),light(b)];return (Math.max(...values)+.05)/(Math.min(...values)+.05);}
test('paired colors and workspace text meet 4.5:1 contrast',()=>{
  for(const p of Object.values(PALETTES)) for (const ink of [p.fg,p.muted,p.accent]) assert.ok(contrast(p.panel,ink)>=4.5,p.name+' '+ink);
  HUES.forEach((row,i)=>TONES.forEach((t,j)=>{const s=swatch(i,j);assert.ok(contrast(s.fill,s.fontColor)>=4.5,row[0]+' '+t);}));
});
