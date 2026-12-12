import { parseDocument } from "./model.js";
import { tidy } from "./layout.js";
import { themeSource } from "./themes.js";

export const templates = [
  ["Request flow", "client: Client {shape: oval}\napi: API\nstore: Data {shape: cylinder}\nclient -> api: Request\napi -> store: Read\nstore -> api: Rows","Data flow","Minimal"],
  ["Decision tree", "start: Start {shape: oval}\ncheck: Ready? {shape: diamond}\nyes: Continue\nno: Review\nstart -> check\ncheck -> yes: Yes\ncheck -> no: No","Flowcharts","Modern"],
  ["Worker pipeline", "producer: Producer\njobs: Jobs {shape: queue}\nworker: Worker\nsink: Storage {shape: cylinder}\nproducer -> jobs -> worker -> sink","System architecture","Architectural"],
  ["Trust boundary", "zone: Internal {style.stroke-dash: 4; style.fill: transparent}\nzone.api: Service\nzone.db: Database {shape: cylinder}\nuser: User {shape: person}\nuser -> zone.api -> zone.db","Threat modeling","Modern"],
  ["Regional service", "edge: CDN {shape: cloud}\nregion: Region\nregion.lb: Balancer\nregion.east: Service A\nregion.west: Service B\nregion.data: Cluster {shape: cylinder}\nedge -> region.lb\nregion.lb -> region.east -> region.data\nregion.lb -> region.west -> region.data","Cloud","Architectural"],
  ["Office network", "wan: Internet {shape: cloud}\nrouter: Router {shape: hexagon}\nswitch1: Switch\nprint: Printer\nwork: Workstations\nwan -> router -> switch1 -> work\nswitch1 -> print","Network","Minimal"],
  ["Round trip", "app: App\napi: Service\ndb: Store {shape: cylinder}\napp -> api: 1. Ask\napi -> db: 2. Read\ndb -> api: 3. Rows\napi -> app: 4. Reply","Message sequence","Modern"],
  ["Idea map", "topic: Big idea {shape: oval}\nwhy: Why now?\nwho: Who benefits?\nnext: Experiments\ntopic -> why\ntopic -> who\ntopic -> next","Brainstorming","Sketch"],
  ["Weekly notes", "goals: Goals {shape: page}\nlearn: Learnings {shape: page}\nnext: Next week {shape: page}\ngoals -> learn -> next","Personal notes","Modern"],
];
const prepared=new Map();
export function templateSource(i) {
  if (!prepared.has(i)) {
    const [,source,,preset]=templates[i],{nodes,edges}=parseDocument(source);
    prepared.set(i,themeSource(tidy(source,nodes,edges),preset));
  }
  return prepared.get(i);
}
