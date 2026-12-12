export const MONO = "Geist Mono";
export const UI = { font:"Geist", body:13, small:12, step:4, radius:12, control:32, tool:38 };
function palette(name,bg,panel,raised,hover,border,fg,muted,accent,stroke,light=false) {
  return {name,bg,panel,raised,hover,border,fg,muted,accent,stroke,light,node:panel,
    selection:accent+"23",error:light?"#AF303B":"#FF999E"};
}
export const PALETTES = {
  dark: palette("Obsidian","#101113","#181A1E","#212329","#292C33","#30333B","#E6E8ED","#A3A8B5","#A4A5FF","#858A9B"),
  light: palette("Paper","#F7F7F5","#FFFFFF","#F1F1EF","#EAEAE7","#E0E0DC","#232326","#686873","#635BCE","#595962",true),
  graphite: palette("Graphite","#1A1A1A","#242424","#303030","#383838","#414141","#FAFAFA","#BDBDBD","#DADADA","#949494"),
  midnight: palette("Midnight","#0C1120","#131C31","#1B2741","#24334D","#303E5C","#E5EDFF","#A1B2CE","#8CBAFF","#778EBA"),
  nord: palette("Nord","#242A35","#2E3440","#3B4252","#434C5E","#4C566A","#ECEFF4","#C0CAD9","#88C0D0","#91A4BA"),
  sepia: palette("Sepia","#F4EEDF","#FFFAEC","#F0E7D2","#EDE2CC","#DACDB4","#382F26","#756247","#915022","#816F55",true),
  oled: palette("OLED","#000000","#0D0D0F","#19191B","#232327","#2D2D34","#EBEBEF","#9696A5","#AEA9FF","#898991"),
};
export function systemPalette(theme) {
  const light=parseInt(theme.canvas.slice(1,3),16)>140;
  const base=light?PALETTES.light:PALETTES.dark;
  return {...base,bg:theme.canvas,panel:theme.popover,raised:theme.raised,hover:theme.hover,border:theme.border,
    fg:theme.foreground,muted:theme.muted,accent:theme.accent,node:theme.surface,selection:theme.selection};
}
