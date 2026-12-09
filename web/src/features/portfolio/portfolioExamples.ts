/**
 * Example portfolios made by Fockis to show what a portfolio can look like.
 * They are labelled "Example" everywhere they appear and are not real people.
 * (Not stored in the database; never shown as user data.)
 */
import type { PublicView } from "./portfolioApi";

const base = {
  template: "fockis-professional",
  customize: { accent: "navy", font: "modern", sectionOrder: ["projects", "labs", "about", "skills", "certificates", "education", "experience", "internships", "research", "resume", "links", "contact"], hiddenSections: [], featuredProjectIds: [], showStats: false, footerText: "" },
  internships: [],
  research: [],
  resume: null,
  contact: { enabled: false },
  stats: null,
  searchIndexing: false,
};

const vlan = {
  id: "ex-vlan",
  kind: "lab",
  slug: "vlan-configuration-and-network-segmentation",
  title: "VLAN Configuration and Network Segmentation",
  summary: "Segmented a small office network into three VLANs with inter-VLAN routing on a router-on-a-stick.",
  type: "practical_lab",
  difficulty: "beginner",
  tools: ["Cisco Packet Tracer"],
  skills: ["VLANs", "Trunking", "Inter-VLAN routing"],
  coverArt: "topology",
  objectives: "- Create VLAN 10 (Admin), 20 (Staff) and 30 (Guests)\n- Configure trunk links between switches\n- Route between VLANs with sub-interfaces\n- Verify isolation and connectivity",
  scenario: "A small office needs to separate administrative, staff and guest traffic on the same physical switches.",
  topology: "Two Cisco 2960 switches connected by an 802.1Q trunk, one 2911 router on a stick, six PCs (two per VLAN).",
  ipTable: [
    ["Device", "Interface", "IP address", "Subnet mask", "Gateway", "VLAN"],
    ["R1", "G0/0.10", "192.168.10.1", "255.255.255.0", "—", "10"],
    ["R1", "G0/0.20", "192.168.20.1", "255.255.255.0", "—", "20"],
    ["PC-A1", "Fa0", "192.168.10.11", "255.255.255.0", "192.168.10.1", "10"],
    ["PC-S1", "Fa0", "192.168.20.11", "255.255.255.0", "192.168.20.1", "20"],
  ],
  commands: "```\nSW1(config)# vlan 10\nSW1(config-vlan)# name ADMIN\nSW1(config)# interface range fa0/1-2\nSW1(config-if-range)# switchport mode access\nSW1(config-if-range)# switchport access vlan 10\nSW1(config)# interface g0/1\nSW1(config-if)# switchport mode trunk\nR1(config)# interface g0/0.10\nR1(config-subif)# encapsulation dot1Q 10\nR1(config-subif)# ip address 192.168.10.1 255.255.255.0\n```",
  testing: "Pinged between hosts in the same VLAN (success) and across VLANs through the router (success after sub-interfaces were up). `show vlan brief` and `show interfaces trunk` confirmed the configuration.",
  results: "All three VLANs isolated at layer 2 and reachable at layer 3 through R1.",
  troubleshooting: "Inter-VLAN ping failed at first because the trunk allowed only VLAN 1. Fixed with `switchport trunk allowed vlan 10,20,30`.",
  lessons: "Always check the allowed VLAN list on trunks before debugging routing.",
  conclusion: "The network is segmented as required and documented for future changes.",
  completionDate: "2026-10",
  files: [],
  cover: null,
  draft: false,
};

const pfsense = {
  ...vlan,
  id: "ex-pfsense",
  slug: "firewall-configuration-with-pfsense",
  title: "Firewall Configuration with pfSense",
  summary: "Built a pfSense firewall with LAN/DMZ rules, NAT and logging in VirtualBox.",
  difficulty: "intermediate",
  tools: ["pfSense", "VirtualBox"],
  skills: ["Firewall rules", "NAT", "Network security"],
  coverArt: "firewall",
  ipTable: [],
  commands: "",
  completionDate: "2026-11",
};

const wireshark = {
  ...vlan,
  id: "ex-wireshark",
  kind: "project",
  slug: "network-traffic-analysis-with-wireshark",
  title: "Network Traffic Analysis with Wireshark",
  summary: "Captured and analysed DNS, HTTP and TLS traffic to spot a suspicious beacon.",
  type: "academic",
  difficulty: "intermediate",
  tools: ["Wireshark", "Kali Linux"],
  skills: ["Packet analysis", "Security monitoring"],
  coverArt: "traffic",
  ipTable: [],
  commands: "```\nhttp.request && ip.dst != 10.0.0.0/8\ndns.qry.name contains \"update\"\n```",
  completionDate: "2026-11",
};

export const EXAMPLES: { key: string; view: PublicView }[] = [
  {
    key: "cybersecurity-student",
    view: {
      ...base,
      profile: {
        username: "example-cyber",
        fullName: "Jordan Example",
        title: "Cybersecurity Student",
        field: "Cybersecurity",
        school: "Example Community College",
        location: "Ohio, USA",
        bio: "Focused on network security, ethical hacking, and system administration through hands-on labs and real-world projects.",
        about: "I document every lab I complete so employers can see how I work, not just what I studied.",
        links: [],
        photo: null,
        accountPhoto: "",
        expectedGraduation: "2027-05",
      },
      featured: [vlan, pfsense, wireshark],
      projects: [wireshark],
      labs: [vlan, pfsense],
      certificates: [{ id: "ex-c1", kind: "certificate", title: "CompTIA Security+ (example)", issuer: "CompTIA", issueDate: "2026-06", verification: "user_uploaded", draft: false }],
      education: [{ id: "ex-e1", kind: "education", school: "Example Community College", degree: "A.S.", program: "Cybersecurity", status: "enrolled", expectedGraduation: "2027-05", draft: false }],
      experience: [],
      skills: ["Network security", "VLANs", "Firewalls", "Wireshark", "Linux", "Windows Server"].map((name, i) => ({ id: `ex-s${i}`, kind: "skill", name, group: "technical", draft: false })),
    } as unknown as PublicView,
  },
  {
    key: "software-developer",
    view: {
      ...base,
      profile: { username: "example-dev", fullName: "Alex Example", title: "Software Developer", field: "Computer Science", school: "Example University", location: "Port-au-Prince, Haiti", bio: "Full-stack developer building accessible web apps.", links: [], photo: null, accountPhoto: "" },
      featured: [],
      projects: [
        { ...wireshark, id: "ex-d1", slug: "task-planner-web-app", title: "Task Planner Web App", summary: "A React and NestJS planner with offline support.", tools: ["React", "NestJS", "MongoDB"], coverArt: "code", difficulty: "advanced", commands: "" },
        { ...wireshark, id: "ex-d2", slug: "accessibility-audit", title: "Accessibility Audit Toolkit", summary: "Scripts that check colour contrast and labels.", tools: ["TypeScript"], coverArt: "code", difficulty: "intermediate", commands: "" },
      ],
      labs: [],
      certificates: [],
      education: [{ id: "ex-e2", kind: "education", school: "Example University", degree: "B.S.", program: "Computer Science", status: "graduated", draft: false }],
      experience: [{ id: "ex-x1", kind: "experience", organization: "Example Studio", position: "Junior Developer", type: "employment", startDate: "2025-01", current: true, draft: false }],
      skills: ["TypeScript", "React", "Node.js", "SQL"].map((name, i) => ({ id: `ex-ds${i}`, kind: "skill", name, group: "programming", draft: false })),
    } as unknown as PublicView,
  },
  {
    key: "it-networking",
    view: {
      ...base,
      profile: { username: "example-net", fullName: "Sam Example", title: "IT & Networking Technician", field: "IT & Networking", school: "Example Technical Institute", location: "Montréal, Canada", bio: "Help desk and network technician who loves clean cabling and clear documentation.", links: [], photo: null, accountPhoto: "" },
      featured: [],
      projects: [],
      labs: [{ ...vlan, id: "ex-n1" }, { ...pfsense, id: "ex-n2" }],
      certificates: [{ id: "ex-c2", kind: "certificate", title: "Cisco CCNA (example)", issuer: "Cisco", issueDate: "2026-03", verification: "user_uploaded", draft: false }],
      education: [],
      experience: [],
      skills: ["Routing", "Switching", "Windows", "Active Directory"].map((name, i) => ({ id: `ex-ns${i}`, kind: "skill", name, group: "networking", draft: false })),
    } as unknown as PublicView,
  },
];
