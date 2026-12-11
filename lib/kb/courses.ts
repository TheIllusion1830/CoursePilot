// Synthetic course catalog for the fictional "Northbridge Institute of Technology" (NIT),
// 2026-27 catalog, Spring 2027 term. All data is invented for demonstration purposes.
import type { Course, Day, Section } from "../types";

const MWF: Day[] = ["M", "W", "F"];
const TR: Day[] = ["T", "R"];
const MW: Day[] = ["M", "W"];

function s(id: string, days: Day[], start: string, end: string, instructor: string, seats: number, capacity = 40, mode: Section["mode"] = "in-person"): Section {
  return { id, days, start, end, instructor, seats, capacity, mode };
}

const SP = ["Spring 2027", "Fall 2026"];
const SPONLY = ["Spring 2027"];

export const COURSES: Course[] = [
  // ---------------- Computer Science ----------------
  { code: "CS 101", title: "Introduction to Programming", dept: "CS", level: 100, credits: 4, prereqs: [], tags: ["programming", "core"], workload: 10, offered: SP,
    description: "Problem solving and programming in Python: control flow, functions, data types, testing and debugging.",
    sections: [s("CS101-01", MWF, "09:00", "09:50", "Dr. Alvarez", 12, 60), s("CS101-02", TR, "14:00", "15:15", "Dr. Okafor", 20, 60)] },
  { code: "CS 102", title: "Data Structures", dept: "CS", level: 100, credits: 4, prereqs: [["CS 101"]], tags: ["programming", "core"], workload: 11, offered: SP,
    description: "Lists, stacks, queues, trees, hash tables, graphs and their analysis; object-oriented design in Java.",
    sections: [s("CS102-01", MWF, "10:00", "10:50", "Dr. Chen", 8), s("CS102-02", TR, "11:00", "12:15", "Dr. Chen", 15)] },
  { code: "CS 210", title: "Computer Organization", dept: "CS", level: 200, credits: 3, prereqs: [["CS 102"]], tags: ["systems", "core"], workload: 9, offered: SP,
    description: "Data representation, assembly language, processor datapath, memory hierarchy and caches.",
    sections: [s("CS210-01", MWF, "11:00", "11:50", "Dr. Patel", 10), s("CS210-02", TR, "09:30", "10:45", "Dr. Patel", 6)] },
  { code: "CS 220", title: "Design and Analysis of Algorithms", dept: "CS", level: 200, credits: 3, prereqs: [["CS 102"], ["MATH 150"]], tags: ["theory", "core"], workload: 11, offered: SP,
    description: "Asymptotic analysis, divide and conquer, greedy algorithms, dynamic programming, graph algorithms, NP-completeness.",
    sections: [s("CS220-01", MWF, "13:00", "13:50", "Dr. Nguyen", 9), s("CS220-02", TR, "15:30", "16:45", "Dr. Nguyen", 14)] },
  { code: "CS 230", title: "Software Engineering", dept: "CS", level: 200, credits: 3, prereqs: [["CS 102"]], tags: ["software", "core", "web"], workload: 9, offered: SP,
    description: "Requirements, design, version control, testing, agile team projects.",
    sections: [s("CS230-01", TR, "11:00", "12:15", "Prof. Rossi", 12), s("CS230-02", MW, "15:00", "16:15", "Prof. Rossi", 18)] },
  { code: "CS 310", title: "Operating Systems", dept: "CS", level: 300, credits: 3, prereqs: [["CS 210"]], tags: ["systems", "core"], workload: 12, offered: SP,
    description: "Processes, threads, scheduling, synchronization, virtual memory, file systems.",
    sections: [s("CS310-01", TR, "09:30", "10:45", "Dr. Kim", 7), s("CS310-02", MWF, "14:00", "14:50", "Dr. Kim", 11)] },
  { code: "CS 320", title: "Database Systems", dept: "CS", level: 300, credits: 3, prereqs: [["CS 102"]], tags: ["data", "systems", "web"], workload: 9, offered: SP,
    description: "Relational model, SQL, normalization, indexing, transactions and query processing.",
    sections: [s("CS320-01", MWF, "10:00", "10:50", "Dr. Haddad", 2), s("CS320-02", TR, "14:00", "15:15", "Dr. Haddad", 13)] },
  { code: "CS 330", title: "Computer Networks", dept: "CS", level: 300, credits: 3, prereqs: [["CS 210"]], tags: ["systems", "networks", "security"], workload: 9, offered: SP,
    description: "Layered architectures, TCP/IP, routing, congestion control, network programming.",
    sections: [s("CS330-01", MWF, "11:00", "11:50", "Dr. Silva", 14), s("CS330-02", TR, "15:30", "16:45", "Dr. Silva", 10)] },
  { code: "CS 340", title: "Machine Learning", dept: "CS", level: 300, credits: 3, prereqs: [["CS 220"], ["MATH 220"]], tags: ["ai", "data"], workload: 11, offered: SP,
    description: "Supervised and unsupervised learning, regression, classification, model evaluation, neural network basics.",
    sections: [s("CS340-01", TR, "11:00", "12:15", "Dr. Ibrahim", 5), s("CS340-02", MW, "16:30", "17:45", "Dr. Ibrahim", 9)] },
  { code: "CS 345", title: "Artificial Intelligence", dept: "CS", level: 300, credits: 3, prereqs: [["CS 220"]], tags: ["ai"], workload: 10, offered: SP,
    description: "Search, constraint satisfaction, knowledge representation, planning, probabilistic reasoning and intelligent agents.",
    sections: [s("CS345-01", MW, "10:00", "11:15", "Dr. Moreau", 3), s("CS345-02", TR, "09:30", "10:45", "Dr. Moreau", 16)] },
  { code: "CS 350", title: "Computer Security", dept: "CS", level: 300, credits: 3, prereqs: [["CS 210"]], tags: ["security", "systems"], workload: 10, offered: SP,
    description: "Threat models, memory safety, authentication, access control, web and network security.",
    sections: [s("CS350-01", TR, "14:00", "15:15", "Dr. Volkov", 11)] },
  { code: "CS 360", title: "Web Application Development", dept: "CS", level: 300, credits: 3, prereqs: [["CS 230"]], tags: ["web", "software"], workload: 9, offered: SP,
    description: "Full-stack web development: HTTP, REST APIs, front-end frameworks, deployment.",
    sections: [s("CS360-01", MW, "13:30", "14:45", "Prof. Laurent", 17), s("CS360-02", TR, "18:00", "19:15", "Prof. Laurent", 22, 40, "hybrid")] },
  { code: "CS 370", title: "Theory of Computation", dept: "CS", level: 300, credits: 3, prereqs: [["CS 220"]], tags: ["theory"], workload: 9, offered: SP,
    description: "Automata, regular and context-free languages, Turing machines, decidability.",
    sections: [s("CS370-01", MWF, "09:00", "09:50", "Dr. Nguyen", 20)] },
  { code: "CS 410", title: "Deep Learning", dept: "CS", level: 400, credits: 3, prereqs: [["CS 340"]], tags: ["ai"], workload: 12, offered: SP,
    description: "Deep neural networks, CNNs, RNNs, transformers, optimisation and regularisation.",
    sections: [s("CS410-01", TR, "14:00", "15:15", "Dr. Ibrahim", 8)] },
  { code: "CS 420", title: "Natural Language Processing", dept: "CS", level: 400, credits: 3, prereqs: [["CS 340"]], tags: ["ai", "data"], workload: 11, offered: SP,
    description: "Language models, embeddings, sequence labelling, retrieval-augmented generation and LLM applications.",
    sections: [s("CS420-01", MW, "15:00", "16:15", "Dr. Moreau", 6)] },
  { code: "CS 430", title: "Distributed Systems", dept: "CS", level: 400, credits: 3, prereqs: [["CS 310"]], tags: ["systems"], workload: 11, offered: SP,
    description: "Consistency, replication, consensus, fault tolerance, large-scale system design.",
    sections: [s("CS430-01", TR, "11:00", "12:15", "Dr. Kim", 12)] },
  { code: "CS 440", title: "Cloud Computing", dept: "CS", level: 400, credits: 3, prereqs: [["CS 330"]], tags: ["systems", "web"], workload: 9, offered: SP,
    description: "Virtualisation, containers, serverless, cloud storage and DevOps practices.",
    sections: [s("CS440-01", MW, "10:00", "11:15", "Dr. Silva", 15, 40, "hybrid")] },
  { code: "CS 450", title: "Applied Cryptography", dept: "CS", level: 400, credits: 3, prereqs: [["CS 350"], ["MATH 150"]], tags: ["security", "theory"], workload: 10, offered: SP,
    description: "Symmetric and public-key cryptography, protocols, zero-knowledge proofs and their applications.",
    sections: [s("CS450-01", MWF, "14:00", "14:50", "Dr. Volkov", 9)] },
  { code: "CS 480", title: "Senior Capstone Project", dept: "CS", level: 400, credits: 4, prereqs: [["CS 230"]], minCredits: 90, tags: ["software", "capstone"], workload: 14, offered: SP,
    description: "Team-based design and implementation of a substantial software system for a real client.",
    sections: [s("CS480-01", TR, "15:30", "17:15", "Prof. Rossi", 10)] },
  { code: "CS 490", title: "AI Ethics and Society", dept: "CS", level: 400, credits: 3, prereqs: [["CS 340", "CS 345"]], tags: ["ai", "ethics"], workload: 7, offered: SP,
    description: "Fairness, accountability, transparency, privacy and the societal impact of AI systems.",
    sections: [s("CS490-01", MW, "13:30", "14:45", "Dr. Adeyemi", 18)] },
  // ---------------- Mathematics ----------------
  { code: "MATH 120", title: "Calculus I", dept: "MATH", level: 100, credits: 4, prereqs: [], tags: ["math", "core"], workload: 10, offered: SP,
    description: "Limits, derivatives, applications of differentiation, introduction to integration.",
    sections: [s("MATH120-01", MWF, "08:00", "08:50", "Dr. Fischer", 25, 80), s("MATH120-02", TR, "12:30", "13:45", "Dr. Fischer", 30, 80)] },
  { code: "MATH 130", title: "Calculus II", dept: "MATH", level: 100, credits: 4, prereqs: [["MATH 120"]], tags: ["math", "core"], workload: 10, offered: SP,
    description: "Integration techniques, sequences and series, parametric equations.",
    sections: [s("MATH130-01", MWF, "09:00", "09:50", "Dr. Fischer", 18), s("MATH130-02", TR, "11:00", "12:15", "Dr. Lopez", 12)] },
  { code: "MATH 150", title: "Discrete Mathematics", dept: "MATH", level: 100, credits: 3, prereqs: [], tags: ["math", "theory", "core"], workload: 8, offered: SP,
    description: "Logic, proofs, sets, combinatorics, relations, graphs.",
    sections: [s("MATH150-01", MWF, "11:00", "11:50", "Dr. Lopez", 20), s("MATH150-02", TR, "14:00", "15:15", "Dr. Lopez", 16)] },
  { code: "MATH 210", title: "Probability and Statistics", dept: "MATH", level: 200, credits: 3, prereqs: [["MATH 120"]], tags: ["math", "data", "core"], workload: 8, offered: SP,
    description: "Probability, random variables, distributions, estimation, hypothesis testing, regression.",
    sections: [s("MATH210-01", TR, "09:30", "10:45", "Dr. Osei", 14), s("MATH210-02", MWF, "13:00", "13:50", "Dr. Osei", 10)] },
  { code: "MATH 220", title: "Linear Algebra", dept: "MATH", level: 200, credits: 3, prereqs: [["MATH 130"]], tags: ["math", "core", "ai"], workload: 8, offered: SP,
    description: "Vector spaces, matrices, linear transformations, eigenvalues, orthogonality and SVD.",
    sections: [s("MATH220-01", MWF, "10:00", "10:50", "Dr. Osei", 11), s("MATH220-02", TR, "15:30", "16:45", "Dr. Lopez", 15)] },
  { code: "MATH 310", title: "Numerical Methods", dept: "MATH", level: 300, credits: 3, prereqs: [["MATH 220"], ["CS 101"]], tags: ["math", "data"], workload: 9, offered: SP,
    description: "Floating point, root finding, interpolation, numerical linear algebra and ODE solvers.",
    sections: [s("MATH310-01", TR, "12:30", "13:45", "Dr. Fischer", 19)] },
  // ---------------- Data Science ----------------
  { code: "DS 200", title: "Introduction to Data Science", dept: "DS", level: 200, credits: 3, prereqs: [["CS 101"]], tags: ["data", "core"], workload: 8, offered: SP,
    description: "Data wrangling with pandas, exploratory analysis, visualisation and reproducible notebooks.",
    sections: [s("DS200-01", MWF, "14:00", "14:50", "Dr. Wright", 15), s("DS200-02", TR, "09:30", "10:45", "Dr. Wright", 12)] },
  { code: "DS 310", title: "Data Visualization", dept: "DS", level: 300, credits: 3, prereqs: [["DS 200"]], tags: ["data", "web"], workload: 8, offered: SP,
    description: "Perception, visual encodings, interactive dashboards and storytelling with data.",
    sections: [s("DS310-01", MW, "11:30", "12:45", "Dr. Wright", 14)] },
  { code: "DS 320", title: "Data Mining", dept: "DS", level: 300, credits: 3, prereqs: [["DS 200"], ["MATH 210"]], tags: ["data", "ai"], workload: 10, offered: SP,
    description: "Clustering, association rules, anomaly detection, feature engineering and ensemble methods.",
    sections: [s("DS320-01", TR, "12:30", "13:45", "Dr. Haddad", 10)] },
  { code: "DS 410", title: "Big Data Systems", dept: "DS", level: 400, credits: 3, prereqs: [["DS 320"], ["CS 320"]], tags: ["data", "systems"], workload: 11, offered: SP,
    description: "Distributed data processing with Spark, data lakes, stream processing.",
    sections: [s("DS410-01", MW, "16:30", "17:45", "Dr. Haddad", 9)] },
  // ---------------- General education ----------------
  { code: "ENG 101", title: "Academic Writing", dept: "ENG", level: 100, credits: 3, prereqs: [], tags: ["gened", "writing"], workload: 7, offered: SP,
    description: "Argumentative and research writing, citation and revision.",
    sections: [s("ENG101-01", MWF, "12:00", "12:50", "Prof. Brennan", 10, 25), s("ENG101-02", TR, "14:00", "15:15", "Prof. Shah", 6, 25)] },
  { code: "ENG 210", title: "Technical Communication", dept: "ENG", level: 200, credits: 3, prereqs: [["ENG 101"]], tags: ["gened", "writing"], workload: 6, offered: SP,
    description: "Writing documentation, proposals and reports for technical audiences; presentations.",
    sections: [s("ENG210-01", TR, "11:00", "12:15", "Prof. Shah", 8, 25), s("ENG210-02", MW, "15:00", "16:15", "Prof. Brennan", 12, 25)] },
  { code: "PHIL 220", title: "Ethics in Technology", dept: "PHIL", level: 200, credits: 3, prereqs: [], tags: ["gened", "ethics", "humanities"], workload: 6, offered: SP,
    description: "Ethical theories applied to privacy, automation, AI and engineering practice.",
    sections: [s("PHIL220-01", MWF, "12:00", "12:50", "Dr. Adeyemi", 20, 45)] },
  { code: "ECON 101", title: "Principles of Microeconomics", dept: "ECON", level: 100, credits: 3, prereqs: [], tags: ["gened", "social"], workload: 6, offered: SP,
    description: "Supply and demand, consumer choice, markets and market failure.",
    sections: [s("ECON101-01", TR, "12:30", "13:45", "Dr. Ward", 30, 90)] },
  { code: "PSYC 101", title: "Introduction to Psychology", dept: "PSYC", level: 100, credits: 3, prereqs: [], tags: ["gened", "social"], workload: 6, offered: SP,
    description: "Perception, learning, memory, cognition, development and social behaviour.",
    sections: [s("PSYC101-01", MWF, "15:00", "15:50", "Dr. Ito", 25, 90), s("PSYC101-02", [], "00:00", "00:00", "Dr. Ito", 40, 120, "online")] },
  { code: "HIST 150", title: "History of Science and Technology", dept: "HIST", level: 100, credits: 3, prereqs: [], tags: ["gened", "humanities"], workload: 6, offered: SP,
    description: "Scientific revolutions and the social history of computing and technology.",
    sections: [s("HIST150-01", TR, "09:30", "10:45", "Dr. Moretti", 22, 45)] },
  { code: "BUS 230", title: "Technology Entrepreneurship", dept: "BUS", level: 200, credits: 3, prereqs: [], tags: ["gened", "social", "business"], workload: 7, offered: SPONLY,
    description: "Opportunity recognition, lean startup, business models and pitching for tech ventures.",
    sections: [s("BUS230-01", MW, "18:00", "19:15", "Prof. Daniels", 15, 35)] },
];

export const COURSE_MAP: Record<string, Course> = Object.fromEntries(COURSES.map((c) => [c.code, c]));

export function normalizeCode(raw: string): string | null {
  const m = raw.toUpperCase().match(/\b(CS|MATH|DS|ENG|PHIL|ECON|PSYC|HIST|BUS)\s*-?\s*(\d{3})\b/);
  if (!m) return null;
  return `${m[1]} ${m[2]}`;
}

export function extractCodes(text: string): string[] {
  const out: string[] = [];
  const re = /\b(CS|MATH|DS|ENG|PHIL|ECON|PSYC|HIST|BUS)\s*-?\s*(\d{3})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const code = `${m[1].toUpperCase()} ${m[2]}`;
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

export function sectionToString(sec: Section): string {
  if (sec.mode === "online" && sec.days.length === 0) return "Online (asynchronous)";
  return `${sec.days.join("")} ${sec.start}-${sec.end}`;
}

export function courseToText(c: Course): string {
  const pre = c.prereqs.length ? c.prereqs.map((g) => g.join(" or ")).join("; ") : "none";
  const secs = c.sections.map((x) => `${x.id} ${sectionToString(x)} (${x.instructor}, ${x.seats}/${x.capacity} open, ${x.mode})`).join("; ");
  return `${c.code} ${c.title} (${c.credits} credits, level ${c.level}). ${c.description} Prerequisites: ${pre}.${c.minCredits ? ` Requires at least ${c.minCredits} earned credits.` : ""} Topics: ${c.tags.join(", ")}. Estimated workload ${c.workload} hours/week. Offered: ${c.offered.join(", ")}. Spring 2027 sections: ${secs}.`;
}
