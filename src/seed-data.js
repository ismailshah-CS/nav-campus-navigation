// Real IIT Bombay (Powai, Mumbai) campus map data aligned to Web Mercator zoom 16.
// Coordinates use real IIT Bombay GPS locations so slippy map tiles and route tails align accurately.

const campus = require('./campus-data');

const IITB_CONFIG = {
  slug: 'iitb',
  name: 'Indian Institute of Technology Bombay',
  shortName: 'IIT Bombay',
  welcomeTitle: 'Welcome to IIT Bombay',
  welcomeSubtitle:
    'Namaste! Please allow your live location and camera to click a selfie and get accurate directions across IIT Bombay campus.',
  contactInfo: 'IIT Bombay Main Gate Security & Visitor Help Desk • Powai, Mumbai 400076',
  officeStart: '09:00',
  officeEnd: '18:00',
  timezone: 'Asia/Kolkata',
  allowOutsideCampusMap: false,
  mapWidth: 1000,
  mapHeight: 700,
  originLat: 19.1315,
  originLng: 72.9146,
  tileZoom: 16,
  // Real IIT Bombay perimeter lat/lng converted to exact map pixels
  boundaryLatLng: [
    [19.1388, 72.9055],
    [19.1388, 72.9228],
    [19.1243, 72.9228],
    [19.1243, 72.9055],
  ],
  deadZonesLatLng: [
    { id: 'dz-library', name: 'Central Library Basement (Low Signal)', lat: 19.1331, lng: 72.9154, radius: 56 },
    { id: 'dz-lhc', name: 'Lecture Hall Lower Wing (Low Signal)', lat: 19.1309, lng: 72.9168, radius: 52 },
  ],
};

// Precompute pixel positions from real IITB GPS coordinates
IITB_CONFIG.boundaryPolygon = IITB_CONFIG.boundaryLatLng.map(([lat, lng]) => campus.gpsToMap(lat, lng, IITB_CONFIG));
IITB_CONFIG.deadZones = IITB_CONFIG.deadZonesLatLng.map((dz) => {
  const pt = campus.gpsToMap(dz.lat, dz.lng, IITB_CONFIG);
  return { id: dz.id, name: dz.name, x: pt.x, y: pt.y, lat: dz.lat, lng: dz.lng, radius: dz.radius };
});

function place(lat, lng) {
  const pt = campus.gpsToMap(lat, lng, IITB_CONFIG);
  return { x: Math.round(pt.x), y: Math.round(pt.y), lat, lng };
}

const RAW_BUILDINGS = [
  { id: 'main_gate', name: 'IIT Bombay Main Gate (Powai)', shortLabel: 'Main Gate', category: 'Entry / Exit', lat: 19.1253, lng: 72.9175, width: 108, height: 34, color: '#1e4620', description: 'Adi Shankaracharya Marg Main Gate & Security Desk', floors: [{ floor: 0, name: 'Gatehouse', rooms: ['Visitor Pass Counter', 'Security Desk'] }] },
  { id: 'vmcc', name: 'Victor Menezes Convention Centre (VMCC)', shortLabel: 'VMCC', category: 'Events & Conferences', lat: 19.1327, lng: 72.9171, width: 102, height: 42, color: '#7c3aed', description: 'Conferences, Seminars & Guest Registration', floors: [{ floor: 0, name: 'Ground Floor', rooms: ['Reception', 'Auditorium'] }] },
  { id: 'lhc', name: 'Lecture Hall Complex (LHC)', shortLabel: 'LHC', category: 'Academic', lat: 19.1309, lng: 72.9169, width: 98, height: 42, color: '#0369a1', description: 'Lecture Halls LT-101 to LT-305', hasDeadZone: true, floors: [{ floor: 0, name: 'Ground Floor', rooms: ['LH 101', 'LH 102'] }, { floor: 1, name: '1st Floor', rooms: ['LH 201', 'LH 202'] }] },
  { id: 'kresit', name: 'KReSIT (CSE Department)', shortLabel: 'KReSIT / CSE', category: 'Department', lat: 19.1304, lng: 72.9157, width: 106, height: 42, color: '#1d4ed8', description: 'Computer Science & Engineering Department', floors: [{ floor: 0, name: 'Ground', rooms: ['CSE Office', 'Foyer'] }, { floor: 2, name: '2nd Floor', rooms: ['HOD Cabin', 'Systems Lab'] }] },
  { id: 'central_library', name: 'Central Library (IITB)', shortLabel: 'Central Library', category: 'Academic', lat: 19.1332, lng: 72.9154, width: 112, height: 44, color: '#0f766e', description: 'Main Reading Room & Archives (Low signal in basement)', hasDeadZone: true, floors: [{ floor: -1, name: 'Basement Archives', rooms: ['Thesis Collection'] }, { floor: 0, name: 'Ground Floor', rooms: ['Issue Desk', 'Reading Hall'] }] },
  { id: 'main_building', name: 'Main Building (Admin & Admissions)', shortLabel: 'Main Building', category: 'Administration', lat: 19.1334, lng: 72.9133, width: 124, height: 46, color: '#1e4620', description: 'Director Office, Academic Office, Admissions & Results Cell', floors: [{ floor: 0, name: 'Ground Floor', rooms: ['Academic Section', 'Admissions Desk', 'Results & Verification'] }, { floor: 1, name: '1st Floor', rooms: ['Dean Office', 'Registrar'] }] },
  { id: 'convocation', name: 'Convocation Hall', shortLabel: 'Convocation Hall', category: 'Events', lat: 19.1322, lng: 72.9137, width: 110, height: 42, color: '#9333ea', description: 'Main Convocation & Cultural Hall', floors: [{ floor: 0, name: 'Main Hall', rooms: ['Main Stage', 'Gallery'] }] },
  { id: 'gulmohar', name: 'Gulmohar Restaurant & Guest House', shortLabel: 'Gulmohar', category: 'Amenities', lat: 19.1342, lng: 72.9163, width: 100, height: 38, color: '#d97706', description: 'Guest Dining & Visitor Refreshments', floors: [{ floor: 0, name: 'Dining Floor', rooms: ['Cafeteria', 'Guest Lounge'] }] },
  { id: 'hospital', name: 'IIT Bombay Hospital', shortLabel: 'IITB Hospital', category: 'Medical', lat: 19.1305, lng: 72.9125, width: 104, height: 38, color: '#dc2626', description: '24x7 Campus Medical & Emergency Center', floors: [{ floor: 0, name: 'Ground Floor', rooms: ['OPD', 'Emergency'] }] },
  { id: 'sac', name: 'Student Activity Centre (SAC)', shortLabel: 'SAC & Gymkhana', category: 'Sports & Student', lat: 19.1355, lng: 72.9139, width: 114, height: 40, color: '#15803d', description: 'Indoor Sports, Swimming Pool & Gymkhana Office', floors: [{ floor: 0, name: 'Ground', rooms: ['Sports Office', 'Badminton Hall'] }] },
];

const BUILDINGS = RAW_BUILDINGS.map((b) => {
  const pos = place(b.lat, b.lng);
  return { ...b, x: pos.x, y: pos.y };
});

// Road-aligned IIT Bombay walkway / road graph (along Infinite Corridor, Adi Shankaracharya Marg, Gulmohar Rd, Hillside Rd)
const RAW_NODES = {
  main_gate: [19.1253, 72.9175],
  gate_junction: [19.1274, 72.9168],
  south_circle: [19.1292, 72.9163],
  kresit: [19.1304, 72.9157],
  lhc: [19.1309, 72.9169],
  hospital: [19.1305, 72.9125],
  west_avenue: [19.1322, 72.9128],
  convocation: [19.1322, 72.9137],
  main_building: [19.1334, 72.9133],
  central_corridor: [19.1326, 72.9154],
  central_library: [19.1332, 72.9154],
  vmcc: [19.1327, 72.9171],
  gulmohar: [19.1342, 72.9163],
  sac: [19.1355, 72.9139],
};

const GRAPH_NODES = {};
for (const [id, [lat, lng]] of Object.entries(RAW_NODES)) {
  const pt = place(lat, lng);
  GRAPH_NODES[id] = { x: pt.x, y: pt.y, lat, lng };
}

const GRAPH_EDGES = [
  ['main_gate', 'gate_junction'],
  ['gate_junction', 'south_circle'],
  ['south_circle', 'kresit'],
  ['south_circle', 'lhc'],
  ['south_circle', 'hospital'],
  ['kresit', 'lhc'],
  ['kresit', 'central_corridor'],
  ['lhc', 'vmcc'],
  ['hospital', 'west_avenue'],
  ['west_avenue', 'convocation'],
  ['west_avenue', 'main_building'],
  ['convocation', 'main_building'],
  ['convocation', 'central_corridor'],
  ['main_building', 'central_library'],
  ['main_building', 'sac'],
  ['central_corridor', 'central_library'],
  ['central_corridor', 'vmcc'],
  ['central_library', 'gulmohar'],
  ['vmcc', 'gulmohar'],
  ['gulmohar', 'sac'],
];

const IITB_MAP = {
  config: IITB_CONFIG,
  buildings: BUILDINGS,
  graphNodes: GRAPH_NODES,
  graphEdges: GRAPH_EDGES,
  workOptions: [
    { id: 'work-adm-commerce', title: 'Admission — Commerce Stream', buildingId: 'main_building', category: 'Admission', room: 'Main Building, Ground Floor Counter 1', keywords: 'admission addmission commerce joining inquiry', workRangeRadius: 105 },
    { id: 'work-adm-science', title: 'Admission — Science Stream', buildingId: 'main_building', category: 'Admission', room: 'Main Building, Ground Floor Counter 2', keywords: 'admission addmission science joining inquiry', workRangeRadius: 105 },
    { id: 'work-res-commerce', title: 'Results — Commerce Stream', buildingId: 'main_building', category: 'Results', room: 'Main Building, Academic / Results Desk 1', keywords: 'results marksheet commerce verification', workRangeRadius: 105 },
    { id: 'work-res-science', title: 'Results — Science Stream', buildingId: 'main_building', category: 'Results', room: 'Main Building, Academic / Results Desk 2', keywords: 'results marksheet science verification', workRangeRadius: 105 },
    { id: 'work-kresit', title: 'KReSIT / CSE Department Meeting', buildingId: 'kresit', category: 'Department', room: 'KReSIT Ground / 2nd Floor', keywords: 'cse kresit computer science professor meeting', workRangeRadius: 105 },
    { id: 'work-vmcc', title: 'Conference / Seminar at VMCC', buildingId: 'vmcc', category: 'Events', room: 'VMCC Reception & Halls', keywords: 'vmcc conference seminar event workshop guest', workRangeRadius: 105 },
    { id: 'work-library', title: 'Central Library Visit', buildingId: 'central_library', category: 'Academic', room: 'Central Library Reading Hall', keywords: 'library books archive study reading', workRangeRadius: 105 },
    { id: 'work-lhc', title: 'Lecture Hall Complex (LHC)', buildingId: 'lhc', category: 'Academic', room: 'LHC Lecture Rooms', keywords: 'lhc lecture hall exam class', workRangeRadius: 100 },
    { id: 'work-convocation', title: 'Convocation Hall Event', buildingId: 'convocation', category: 'Events', room: 'Convocation Hall Main Entry', keywords: 'convocation hall ceremony auditorium', workRangeRadius: 105 },
    { id: 'work-gulmohar', title: 'Gulmohar Cafeteria / Guest House', buildingId: 'gulmohar', category: 'Amenities', room: 'Gulmohar Dining & Guest Lounge', keywords: 'gulmohar food canteen coffee guest house', workRangeRadius: 100 },
    { id: 'work-hospital', title: 'IITB Hospital / Medical Center', buildingId: 'hospital', category: 'Medical', room: 'Ground Floor OPD', keywords: 'hospital medical doctor clinic emergency', workRangeRadius: 100 },
    { id: 'work-sac', title: 'SAC / Sports Complex', buildingId: 'sac', category: 'Sports', room: 'Gymkhana Office', keywords: 'sac sports gymkhana swimming ground', workRangeRadius: 105 },
    { id: 'work-exit-gate', title: 'Exit Campus — Back to Main Gate', buildingId: 'main_gate', category: 'Exit', room: 'Powai Main Gate', keywords: 'exit back return gate leave home done', workRangeRadius: 95 },
  ],
  facultyList: [
    { id: 'fac-1', name: 'Prof. R. Kulkarni', stream: 'Commerce', role: 'Admissions & Commerce Coordinator', buildingId: 'main_building' },
    { id: 'fac-2', name: 'Prof. M. Joshi', stream: 'Commerce', role: 'Results & Academic Desk (Commerce)', buildingId: 'main_building' },
    { id: 'fac-3', name: 'Dr. A. Nair', stream: 'Science', role: 'Admissions & Science Dean', buildingId: 'main_building' },
    { id: 'fac-4', name: 'Dr. K. Iyer', stream: 'Science', role: 'Results & Academic Desk (Science)', buildingId: 'main_building' },
    { id: 'fac-5', name: 'Prof. S. Verma', stream: 'CSE / KReSIT', role: 'Computer Science Faculty', buildingId: 'kresit' },
    { id: 'fac-6', name: 'Ms. N. Rao', stream: 'Library', role: 'Central Library Head', buildingId: 'central_library' },
    { id: 'fac-7', name: 'Mr. D. Sawant', stream: 'Events / VMCC', role: 'VMCC Coordinator', buildingId: 'vmcc' },
  ],
};

module.exports = { IITB_MAP };
